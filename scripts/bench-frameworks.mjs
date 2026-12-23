// Run against a built playground. Each page loads one real package entry.
// CPU throttling is emulation. Frame intervals are main-thread rAF samples.
import { chromium, devices } from '@playwright/test';
import { frameworks as list } from '../playground/frameworks.ts';

const baseURL = process.env.VAUL_PLAYGROUND_URL ?? 'http://127.0.0.1:3460';
const rate = Number(process.env.CPU ?? 4);
const runs = Number(process.env.RUNS ?? 5);
const frameworks = list.map(({ id }) => id);
if (process.env.REVERSE === '1') frameworks.reverse();
if (!Number.isInteger(runs) || runs < 1 || !Number.isFinite(rate) || rate < 1)
  throw Error('Expected RUNS >= 1 and CPU >= 1');

async function cycle(page, session) {
  const metrics = async () => {
    const { metrics } = await session.send('Performance.getMetrics');
    return Object.fromEntries(metrics.map(({ name, value }) => [name, value]));
  };
  const before = await metrics();
  const samples = await page.evaluate(async () => {
    const get = (id) => document.querySelector('[data-testid="' + id + '"]');
    const trigger = get('trigger');
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    async function action(button, open) {
      await frame();
      const start = performance.now();
      let last = start;
      let first = null;
      const gaps = [];
      button.click();
      while (performance.now() - start < 6000) {
        await frame();
        const now = performance.now();
        gaps.push(now - last);
        last = now;
        const panel = get('content');
        if (first === null && panel?.getAttribute('data-state') === (open ? 'open' : 'closed')) first = now - start;
        const finished =
          document.querySelector('#events li')?.textContent === (open ? 'Opening finished' : 'Exit finished');
        if (!finished) continue;
        if (open && (!panel?.offsetHeight || document.activeElement !== panel)) continue;
        if (
          !open &&
          (panel?.offsetHeight ||
            document.activeElement !== trigger ||
            document.querySelector('[inert],[data-slot=drawer-viewport]'))
        )
          continue;
        return {
          firstStateFrame: first,
          settled: now - start,
          frames: gaps.length,
          over25: gaps.filter((t) => t > 25).length,
          worst: Math.max(...gaps),
        };
      }
      throw Error('Drawer failed to settle or restore focus on ' + (open ? 'open' : 'close'));
    }
    trigger.focus();
    const open = await action(trigger, true);
    const close = await action(get('close'), false);
    return { open, close };
  });
  const after = await metrics();
  const delta = (key) => after[key] - before[key];
  return {
    ...samples,
    taskMs: 1000 * delta('TaskDuration'),
    layouts: delta('LayoutCount'),
    styles: delta('RecalcStyleCount'),
  };
}

const browser = await chromium.launch();
try {
  for (const profile of ['Desktop Chrome', 'Pixel 7']) {
    for (const example of ['basic', 'heavy']) {
      for (const framework of frameworks) {
        const page = await browser.newPage({ ...devices[profile], baseURL });
        const errors = [];
        page.on('pageerror', (err) => errors.push(err.message));
        page.on('console', (message) => {
          if (message.type() === 'error') errors.push(message.text());
        });
        try {
          const session = await page.context().newCDPSession(page);
          await session.send('Performance.enable');
          await session.send('Emulation.setCPUThrottlingRate', { rate });
          await page.goto('/?framework=' + framework + '&example=' + example);
          await page.locator('#mount[aria-busy=false]').waitFor();
          await page.getByTestId('trigger').waitFor();
          const first = await cycle(page, session);
          const warmed = [];
          for (let i = 0; i < runs; i++) warmed.push(await cycle(page, session));
          console.log(JSON.stringify({ profile, framework, example, rate, first, warmed, errors }));
        } catch (error) {
          errors.push(error.message);
          console.log(JSON.stringify({ profile, framework, example, rate, errors }));
        } finally {
          if (errors.length) process.exitCode = 1;
          await page.close();
        }
      }
    }
  }
} finally {
  await browser.close();
}
