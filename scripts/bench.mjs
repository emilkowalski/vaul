// Measures how a drawer feels on a slow phone: opening, dragging, swiping closed and closing, on a
// light page and a heavy one, and what closed drawers cost a page. Chromium, with its CPU slowed
// down through the DevTools protocol.
//
//   pnpm build && node scripts/bench.mjs            build the test app for production, then measure
//   node scripts/bench.mjs --no-build               measure the last build again
//   node scripts/bench.mjs --runs 9 --cpu 6         more runs, a slower CPU (default 7 runs, 4x)
//   node scripts/bench.mjs --json out.json          also write every number
//   node scripts/bench.mjs --only heavy             scenarios whose name contains "heavy"
//
// Each number is the median over the runs. Frame times come from requestAnimationFrame in the page;
// main-thread time, layouts and style recalcs from the DevTools protocol's Performance domain.
import { chromium, devices } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index === -1 ? fallback : args[index + 1];
};
const RUNS = Number(flag('runs', 7));
const CPU = Number(flag('cpu', 4));
const PORT = Number(flag('port', 3210));
const ONLY = flag('only', '');
const JSON_OUT = flag('json', '');
const root = resolve(import.meta.dirname, '..');
const app = resolve(root, 'test');
const env = { ...process.env, NEXT_DIST_DIR: '.next-bench', NEXT_TELEMETRY_DISABLED: '1' };

if (!args.includes('--no-build')) {
  console.log('Building the test app for production…');
  execFileSync('pnpm', ['exec', 'next', 'build'], { cwd: app, env, stdio: ['ignore', 'ignore', 'inherit'] });
}

// A server left on the port, like one from an interrupted run, would be measured instead.
const base = `http://localhost:${PORT}`;
if (
  await fetch(base, { signal: AbortSignal.timeout(2000) }).then(
    () => true,
    () => false,
  )
) {
  throw new Error(`Something is already serving on port ${PORT}. Stop it, or pass --port.`);
}

// Run next in its own process group so the whole tree (pnpm, next, next-server) can be stopped at the end.
const server = spawn('pnpm', ['exec', 'next', 'start', '-p', String(PORT)], {
  cwd: app,
  env,
  stdio: 'ignore',
  detached: true,
});
const stopServer = () => {
  try {
    process.kill(-server.pid, 'SIGTERM');
  } catch {}
};
process.on('exit', stopServer);
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(130));
for (let tries = 0; ; tries++) {
  try {
    if ((await fetch(base, { signal: AbortSignal.timeout(2000) })).ok) break;
  } catch {}
  if (tries > 100) throw new Error('The test app did not start');
  await sleep(200);
}

console.log(`Serving on ${base}`);
const browser = await chromium.launch();

/** Runs in the page: records every frame and long task until `stop()`. */
const RECORDER = () => {
  const bench = {
    frames: [],
    longTasks: 0,
    frame: null,
    start() {
      this.frames = [];
      this.longTasks = 0;
      observer.takeRecords();
      const loop = (time) => {
        this.frames.push(time);
        this.frame = requestAnimationFrame(loop);
      };
      this.frame = requestAnimationFrame(loop);
    },
    stop() {
      // Another measurement can start before the next paint. Leaving a callback queued
      // would record that paint twice, and once more per subsequent measurement.
      cancelAnimationFrame(this.frame);
      this.frame = null;
      this.longTasks += observer.takeRecords().length;
      const gaps = this.frames.slice(1).map((time, index) => time - this.frames[index]);
      return {
        frames: gaps.length,
        // A frame that took more than one and a half vsyncs: at least one was dropped.
        dropped: gaps.filter((gap) => gap > 25).length,
        worst: Math.max(0, ...gaps),
        longTasks: this.longTasks,
      };
    },
  };
  const observer = new PerformanceObserver((list) => {
    if (bench.frame !== null) bench.longTasks += list.getEntries().length;
  });
  observer.observe({ type: 'longtask', buffered: false });
  window.__bench = bench;
};

const METRICS = [
  'TaskDuration',
  'ScriptDuration',
  'LayoutDuration',
  'RecalcStyleDuration',
  'LayoutCount',
  'RecalcStyleCount',
];

async function metrics(cdp) {
  const { metrics } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(
    metrics.filter(({ name }) => METRICS.includes(name)).map(({ name, value }) => [name, value]),
  );
}

/** Measures `action` in the page: frames, main-thread time in ms, layouts and style recalcs. */
async function measure(page, cdp, action) {
  await page.evaluate(() => window.__bench.start());
  const before = await metrics(cdp);
  const extra = (await action()) ?? {};
  const after = await metrics(cdp);
  const frames = await page.evaluate(() => window.__bench.stop());
  const ms = (name) => Math.round((after[name] - before[name]) * 1000 * 10) / 10;
  return {
    ...frames,
    mainThread: ms('TaskDuration'),
    script: ms('ScriptDuration'),
    layout: ms('LayoutDuration'),
    style: ms('RecalcStyleDuration'),
    layouts: after.LayoutCount - before.LayoutCount,
    styles: after.RecalcStyleCount - before.RecalcStyleCount,
    ...extra,
  };
}

const settle = (page) =>
  page.evaluate(
    () =>
      new Promise((done) => {
        // Until nothing animates on the drawer or its overlay, then two more frames.
        const check = () => {
          const busy = document
            .getAnimations()
            .some((animation) => animation.playState === 'running' && !(animation.timeline instanceof ScrollTimeline));
          if (busy) requestAnimationFrame(check);
          else requestAnimationFrame(() => requestAnimationFrame(done));
        };
        requestAnimationFrame(check);
      }),
  );

/** Opens with a press on the trigger. Also reports how long until the drawer first moves on screen. */
async function open(page, cdp, tap) {
  return measure(page, cdp, async () => {
    await page.evaluate(() => {
      const trigger = document.querySelector('[data-testid="trigger"]');
      window.__opened = null;
      trigger.addEventListener('pointerdown', (event) => (window.__pressed = event.timeStamp), { once: true });
      const watch = (time) => {
        const content = document.querySelector('[data-testid="content"]');
        const moving = content
          ?.getAnimations()
          .some((animation) => animation.playState === 'running' && Number(animation.currentTime) > 0);
        if (moving) window.__opened = time;
        else requestAnimationFrame(watch);
      };
      requestAnimationFrame(watch);
    });
    const box = await page.getByTestId('trigger').boundingBox();
    if (tap) await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.waitForFunction(() => window.__opened !== null);
    const firstMotion = await page.evaluate(() => Math.round(window.__opened - window.__pressed));
    await settle(page);
    const driver = await page.getByTestId('content').getAttribute('data-driver');
    const expected = tap ? 'scroll-snap' : 'pointer';
    if (driver !== expected) throw new Error(`Expected ${expected} driver, got ${driver}`);
    return { firstMotion };
  });
}

// A locator polls for detachment with increasing delays. On the heavy page
// that counted up to another half second of the app's clock after a close.
// Timestamp release and removal on the page, then allow two paints as usual.
async function measureClose(page, cdp, event, action, allowMiss = false) {
  await page.evaluate((event) => {
    const content = document.querySelector('[data-testid="content"]');
    window.__bench.closed = new Promise((resolve) => {
      let released;
      const release = (e) => {
        released = e.timeStamp;
      };
      const finish = (value) => {
        clearTimeout(timeout);
        observer.disconnect();
        window.removeEventListener(event, release, true);
        resolve(value);
      };
      const observer = new MutationObserver(() => {
        if (!content.isConnected) finish(Math.round(performance.now() - released));
      });
      const timeout = setTimeout(() => finish(null), 5000);
      window.addEventListener(event, release, { capture: true, once: true, passive: true });
      observer.observe(content.parentElement.parentElement, { childList: true, subtree: true });
    });
  }, event);
  return measure(page, cdp, async () => {
    await action();
    const releaseToDetach = await page.evaluate(() => window.__bench.closed);
    if (releaseToDetach === null && allowMiss) return { closed: 0, releaseToDetach: null };
    if (!Number.isFinite(releaseToDetach)) throw new Error(`Missing release or detachment for ${event}`);
    await settle(page);
    return { ...(allowMiss && { closed: 1 }), releaseToDetach };
  });
}

async function closeWithEscape(page, cdp) {
  return measureClose(page, cdp, 'keydown', () => page.keyboard.press('Escape'));
}

/** Real mouse input through the DevTools protocol, one move per 16ms like a 60Hz pointer. */
async function mouseDrag(cdp, from, path, { release = true } = {}) {
  const send = (type, x, y, buttons) =>
    cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons, clickCount: 1 });
  await send('mousePressed', from.x, from.y, 1);
  let last = from;
  for (const point of path) {
    const started = Date.now();
    await send('mouseMoved', point.x, point.y, 1);
    last = point;
    await sleep(Math.max(0, 16 - (Date.now() - started)));
  }
  if (release) await send('mouseReleased', last.x, last.y, 0);
}

const line = (from, dy, steps) =>
  Array.from({ length: steps }, (_, index) => ({ x: from.x, y: from.y + (dy * (index + 1)) / steps }));

async function handleCenter(page) {
  const box = await page.getByTestId('handle').boundingBox();
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** A slow drag down by 250px and back up over about a second, then let go where it started. */
async function drag(page, cdp) {
  const from = await handleCenter(page);
  return measure(page, cdp, async () => {
    await mouseDrag(cdp, from, [...line(from, 250, 30), ...line({ x: from.x, y: from.y + 250 }, -250, 30)]);
    await settle(page);
  });
}

/** A flick down: 300px in about 100ms. Measured until the drawer is gone. */
async function swipeClose(page, cdp) {
  const from = await handleCenter(page);
  // A slow flick can fall short. Count misses and close outside the timed step.
  const result = await measureClose(page, cdp, 'pointerup', () => mouseDrag(cdp, from, line(from, 300, 6)), true);
  if (!result.closed) {
    await page.keyboard.press('Escape');
    await page.getByTestId('content').waitFor({ state: 'detached' });
    await settle(page);
  }
  return result;
}

/** A trusted touch flick on a phone, where the drawer moves by native scrolling. */
async function touchSwipeClose(page, cdp) {
  const box = await page.getByTestId('handle').boundingBox();
  const from = { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  return measureClose(page, cdp, 'touchend', async () => {
    const send = (type, y) =>
      cdp.send('Input.dispatchTouchEvent', {
        type,
        touchPoints: y === undefined ? [] : [{ x: from.x, y: Math.round(y) }],
      });
    await send('touchStart', from.y);
    for (let step = 1; step <= 8; step++) {
      const started = Date.now();
      await send('touchMove', from.y + (400 * step) / 8);
      await sleep(Math.max(0, 16 - (Date.now() - started)));
    }
    await send('touchEnd');
  });
}

/** Mounts the page's closed drawers, then resizes the window and moves the pointer over the page. */
async function closedDrawers(page, cdp, count) {
  const mount = await measure(page, cdp, async () => {
    await page.click('#mount');
    // The header's own drawer has a trigger too.
    await page.waitForFunction(
      (count) => document.querySelectorAll('[data-slot="drawer-trigger"]').length > count,
      count,
    );
    await settle(page);
  });
  const size = page.viewportSize();
  const resize = await measure(page, cdp, async () => {
    for (let index = 0; index < 10; index++) {
      await page.setViewportSize({ width: size.width - (index % 2) * 40, height: size.height });
      await settle(page);
    }
  });
  await page.setViewportSize(size);
  const hover = await measure(page, cdp, async () => {
    for (let index = 0; index < 60; index++) {
      await page.mouse.move(20 + index * 5, 120 + index * 8);
    }
    await settle(page);
  });
  return { mount, resize, hover };
}

async function newPage(device, query) {
  const context = await browser.newContext(device);
  const page = await context.newPage();
  await page.addInitScript(RECORDER);
  const cdp = await context.newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.goto(`${base}/bench${query}`);
  await page.getByTestId('trigger').waitFor();
  await page.waitForLoadState('networkidle');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await sleep(300);
  return { context, page, cdp };
}

const DESKTOP = { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 800 } };
const PHONE = devices['Pixel 7'];

const scenarios = [
  ...[
    ['light', ''],
    ['heavy', '?heavy'],
    ['heavy, scaled background', '?heavy&scale'],
  ].map(([name, query]) => ({
    name: `pointer / ${name}`,
    async run() {
      const { context, page, cdp } = await newPage(DESKTOP, query);
      const results = {};
      results['first open'] = await open(page, cdp);
      results['close (Escape)'] = await closeWithEscape(page, cdp);
      results.open = await open(page, cdp);
      results.drag = await drag(page, cdp);
      results['swipe closed'] = await swipeClose(page, cdp);
      await context.close();
      return results;
    },
  })),
  ...[
    ['light', '?native'],
    ['heavy, scaled background', '?native&heavy&scale'],
  ].map(([name, query]) => ({
    name: `touch (scroll-snap) / ${name}`,
    async run() {
      const { context, page, cdp } = await newPage(PHONE, query);
      const results = {};
      results['first open'] = await open(page, cdp, true);
      results['swipe closed'] = await touchSwipeClose(page, cdp);
      results.open = await open(page, cdp, true);
      results['close (Escape)'] = await closeWithEscape(page, cdp);
      await context.close();
      return results;
    },
  })),
  ...[false, true].map((retained) => ({
    name: retained ? '100 retained drawers' : '300 closed drawers',
    async run() {
      const count = retained ? 100 : 300;
      const { context, page, cdp } = await newPage(DESKTOP, `?closed=${count}${retained ? '&retained' : ''}`);
      const results = await closedDrawers(page, cdp, count);
      const mounted = await page.locator('[data-vaul-drawer]').count();
      if (mounted !== (retained ? count : 0)) throw new Error(`Unexpected mounted drawer count: ${mounted}`);
      results['open beside them'] = await open(page, cdp);
      await context.close();
      return results;
    },
  })),
];

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const all = {};
try {
  for (const scenario of scenarios.filter(({ name }) => name.includes(ONLY))) {
    const runs = [];
    for (let run = 0; run < RUNS; run++) {
      process.stdout.write(`\r${scenario.name}: run ${run + 1} of ${RUNS}`);
      runs.push(await scenario.run());
    }
    process.stdout.write('\r');
    const summary = {};
    for (const step of Object.keys(runs[0])) {
      summary[step] = {};
      for (const key of Object.keys(runs[0][step])) {
        const values = runs.map((result) => result[step][key]).filter(Number.isFinite);
        summary[step][key] = values.length ? median(values) : null;
      }
    }
    all[scenario.name] = { summary, runs };
    console.log(`\n${scenario.name}  (median of ${RUNS}, CPU ${CPU}x slower)`);
    console.table(summary);
  }
} finally {
  await browser.close();
  stopServer();
}
if (JSON_OUT) writeFileSync(JSON_OUT, JSON.stringify({ cpu: CPU, runs: RUNS, results: all }, null, 2));
process.exit(0);
