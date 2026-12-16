import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { openDrawer, waitForRest } from './helpers';

/**
 * Plain bottom drawers on touch screens are moved by native scrolling. Drags need trusted touches,
 * which only Chromium's DevTools protocol can send; everything else runs on every touch device.
 */
test.beforeEach(({}, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, 'Native scrolling is for touch screens');
});

async function touchSwipe(
  page: Page,
  from: { x: number; y: number },
  dy: number,
  { ms = 200, release = true, client }: { ms?: number; release?: boolean; client?: CDPSession } = {},
) {
  const cdp = client ?? (await page.context().newCDPSession(page));
  // CDP can take several frames to acknowledge each move. Preserve the
  // requested finger velocity even when other browsers are running.
  const start = Date.now();
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', elapsed: number, y?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      timestamp: (start + elapsed) / 1000,
      touchPoints: y === undefined ? [] : [{ x: Math.round(from.x), y: Math.round(y) }],
    });
  await send('touchStart', 0, from.y);
  const steps = Math.max(4, Math.round(ms / 16));
  for (let step = 1; step <= steps; step++) {
    const elapsed = (ms * step) / steps;
    const remaining = start + elapsed - Date.now();
    if (remaining > 0) await page.waitForTimeout(remaining);
    await send('touchMove', elapsed, from.y + (dy * step) / steps);
  }
  if (release) await send('touchEnd', ms + 1);
  return cdp;
}

test.describe('Native scrolling', () => {
  for (const [section, title] of [
    ['basics', 'Default drawer'],
    ['gestures', 'Drag tracking and release'],
  ] as const) {
    test(`${title} keeps native momentum with event logging`, async ({ page }) => {
      await page.goto(`/playground?native#${section}`);
      await page.waitForLoadState('networkidle');
      const card = page.locator(`#${section} div.rounded-xl`).filter({ hasText: title }).last();
      await card.getByRole('button', { name: 'Open' }).tap();
      await expect(page.locator('[data-vaul-drawer][data-open]')).toHaveAttribute('data-driver', 'scroll-snap');
    });
  }

  test('a page swipe can start while the drawer exits', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Trusted touch input requires Chromium');
    await page.goto('/scrollable-page?native');
    await openDrawer(page);
    const start = await page.evaluate(() => window.scrollY);
    const client = await page.context().newCDPSession(page);
    await page.keyboard.press('Escape');
    await touchSwipe(page, { x: 100, y: 240 }, 150, { ms: 100, client });
    await expect.poll(() => page.evaluate(() => window.scrollY), { intervals: [16] }).toBeLessThan(start);
    await expect(page.getByTestId('content')).toBeVisible();
  });

  for (const path of ['/without-scaled-background', '/with-scaled-background', '/scrollable-page']) {
    test(`${path} opens where the pointer driver puts it, and closes`, async ({ page }) => {
      await page.goto(path);
      await openDrawer(page);
      const pointer = (await page.getByTestId('content').boundingBox())!;
      await expect(page.getByTestId('content')).toHaveAttribute('data-driver', 'pointer');

      await page.goto(`${path}?native`);
      await openDrawer(page);
      const content = page.getByTestId('content');
      test.skip((await content.getAttribute('data-driver')) === 'pointer', 'Not a plain bottom drawer');
      const native = (await content.boundingBox())!;
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(native[key] - pointer[key]), key).toBeLessThan(1);
      }
      await page.keyboard.press('Escape');
      await expect(content).toBeHidden();
    });
  }

  for (const name of ['inline', 'percent', 'calc', 'span', 'span-scroll', 'content-box', 'max-centered', 'm-auto']) {
    test(`a floating drawer (${name}) sits where the pointer driver puts it`, async ({ page }) => {
      const boxOf = async (query: string) => {
        await page.goto(`/compat-3${query}`);
        await openDrawer(page, `${name}-trigger`, `${name}-content`);
        return (await page.getByTestId(`${name}-content`).boundingBox())!;
      };
      const pointer = await boxOf('');
      const native = await boxOf('?native');
      await expect(page.getByTestId(`${name}-content`)).toHaveAttribute('data-driver', 'scroll-snap');
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(native[key] - pointer[key]), key).toBeLessThan(1.5);
      }
    });
  }

  test.describe('with a finger', () => {
    test.beforeEach(({ browserName }) => test.skip(browserName !== 'chromium', 'Needs trusted touches'));

    test('drag tracking keeps native momentum and reports each release once', async ({ page }) => {
      await page.goto('/playground?native&clean#gestures');
      await page.waitForLoadState('networkidle');
      const card = page.locator('#gestures div.rounded-xl').filter({ hasText: 'Drag tracking and release' }).last();
      await card.getByRole('button', { name: 'Open' }).tap();
      const drawer = page.getByRole('dialog', { name: 'Drag me' });
      await waitForRest(drawer);
      await expect(drawer).toHaveAttribute('data-driver', 'scroll-snap');
      const rest = (await drawer.boundingBox())!;
      const start = { x: rest.x + rest.width / 2, y: rest.y + 80 };
      const readout = drawer.locator('.tabular-nums');
      const client = await touchSwipe(page, start, 100, { ms: 360, release: false });
      await page.waitForTimeout(200);
      const distance = (await drawer.boundingBox())!.y - rest.y;
      expect(distance).toBeGreaterThan(50);
      expect(Math.abs(parseInt(await readout.innerText()) - (100 * distance) / rest.height)).toBeLessThan(2);
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(readout).toHaveText('0%');
      await waitForRest(drawer);
      await touchSwipe(page, start, 205, { ms: 135, client });
      await expect(drawer).toBeHidden();
      await page.locator('#playground-log button').last().click();
      await expect(page.getByText('onRelease(open=true)', { exact: true })).toHaveCount(1);
      await expect(page.getByText('onRelease(open=false)', { exact: true })).toHaveCount(1);
    });

    test('a swipe down closes it, and it slides out', async ({ page }) => {
      await page.goto('/with-scaled-background?native');
      await openDrawer(page);
      const content = page.getByTestId('content');
      await expect(content).toHaveAttribute('data-driver', 'scroll-snap');
      const box = (await content.boundingBox())!;
      await touchSwipe(page, { x: box.x + box.width / 2, y: box.y + 60 }, 300);
      await expect(content).toBeHidden();
    });

    test('follows the finger, and settles back from a short slow drag', async ({ page }) => {
      await page.goto('/with-scaled-background?native');
      await openDrawer(page);
      const content = page.getByTestId('content');
      const box = (await content.boundingBox())!;
      const start = { x: box.x + box.width / 2, y: box.y + 60 };
      const client = await touchSwipe(page, start, 80, { ms: 500, release: false });
      const held = (await content.boundingBox())!;
      // Less the few pixels the browser takes to recognize a scroll.
      expect(held.y - box.y).toBeGreaterThan(50);
      expect(held.y - box.y).toBeLessThan(90);
      await page.waitForTimeout(200);
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await waitForRest(content);
      expect(Math.abs((await content.boundingBox())!.y - box.y)).toBeLessThan(1.5);
    });

    test('the scaled background follows the finger', async ({ page }) => {
      await page.goto('/with-scaled-background?native');
      await openDrawer(page);
      const scale = () =>
        page
          .locator('[data-vaul-drawer-wrapper]')
          .evaluate((el) => Number(getComputedStyle(el).transform.match(/matrix\(([^,]+)/)?.[1]));
      await expect.poll(scale).toBeLessThan(1);
      const open = await scale();
      const box = (await page.getByTestId('content').boundingBox())!;
      await touchSwipe(page, { x: box.x + box.width / 2, y: box.y + 60 }, 200, { ms: 400, release: false });
      const dragged = await scale();
      expect(dragged).toBeGreaterThan(open);
      expect(dragged).toBeLessThan(1);
    });

    test('content scrolls with momentum, and only then moves the drawer', async ({ page }) => {
      await page.goto('/playground?native');
      await page.waitForLoadState('networkidle');
      const card = page.locator('div.rounded-xl').filter({ hasText: 'Long scrollable content' }).last();
      await card.getByRole('button', { name: 'Open' }).click();
      const content = page.locator('[data-vaul-drawer][data-open]');
      await waitForRest(content);
      const rest = (await content.boundingBox())!;
      const middle = { x: rest.x + rest.width / 2, y: rest.y + rest.height / 2 };
      const scrolled = () =>
        content.evaluate((el) =>
          Math.max(...[el, ...Array.from(el.querySelectorAll('*'))].map((node) => node.scrollTop)),
        );
      const client = await touchSwipe(page, middle, -250, { ms: 120 });
      await page.waitForTimeout(1000);
      const after = await scrolled();
      // Further than the finger went.
      expect(after).toBeGreaterThan(260);
      expect(Math.abs((await content.boundingBox())!.y - rest.y)).toBeLessThan(1.5);
      await touchSwipe(page, middle, 60, { ms: 500, client });
      await page.waitForTimeout(600);
      expect(await scrolled()).toBeLessThan(after);
      expect(Math.abs((await content.boundingBox())!.y - rest.y)).toBeLessThan(1.5);
    });

    test('one swiped out of sight cannot be pulled back up', async ({ page }) => {
      // As on an iPhone, where UI SDK waits for the scroll to come to rest below the screen.
      await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
      await page.goto('/playground?native');
      await page.waitForLoadState('networkidle');
      const card = page
        .locator('div.rounded-xl')
        .filter({ has: page.getByRole('heading', { name: 'Short content', exact: true }) });
      await card.getByRole('button').last().click();
      const content = page.locator('[data-vaul-drawer][data-open]');
      await waitForRest(content);
      const box = (await content.boundingBox())!;
      const x = box.x + box.width / 2;
      const height = page.viewportSize()!.height;
      // Out of sight, but short of where it's parked.
      const client = await touchSwipe(page, { x, y: box.y + 20 }, 100, { ms: 80, release: false });
      await page.evaluate(() => {
        const host = document.querySelector('[data-vaul-drawer][data-open]')!.parentElement!;
        host.style.scrollSnapType = 'none';
        host.scrollTop = 60;
      });
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(page.locator('[data-vaul-drawer][data-open]')).toHaveCount(0, { timeout: 400 });
      await touchSwipe(page, { x, y: height - 60 }, -300, { client });
      await page.waitForTimeout(400);
      await expect(page.locator('[data-vaul-drawer][data-open]')).toHaveCount(0);
    });

    test('a swipe its owner refuses brings it back, still draggable', async ({ page }) => {
      await page.goto('/controlled?native');
      await openDrawer(page);
      const content = page.getByTestId('content');
      const rest = (await content.boundingBox())!;
      await touchSwipe(page, { x: rest.x + rest.width / 2, y: rest.y + 40 }, 400);
      await page.waitForTimeout(1500);
      await expect(content).toBeVisible();
      expect(Math.abs((await content.boundingBox())!.y - rest.y)).toBeLessThan(1.5);
      const scrolls = await content.evaluate((el) => getComputedStyle(el.parentElement!).overflowY);
      expect(scrolls).toBe('scroll');
    });

    test('swiping nested drawers away puts the ones below back where they were', async ({ page }) => {
      await page.goto('/playground?native');
      await page.waitForLoadState('networkidle');
      const card = page
        .locator('div.rounded-xl')
        .filter({ has: page.getByRole('heading', { name: 'Three levels', exact: true }) });
      await card.getByRole('button').last().click();
      const open = page.locator('[data-vaul-drawer][data-open]');
      const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
      for (const level of [1, 2, 3]) {
        await expect(open).toHaveCount(level);
        await waitForRest(open.last());
        boxes.push((await open.last().boundingBox())!);
        if (level < 3) await open.last().locator('button[aria-haspopup="dialog"]').first().click();
      }
      for (const level of [2, 1]) {
        const top = (await open.last().boundingBox())!;
        // All the way: a slow machine turns a shorter swipe into too slow a one to close it.
        const down = Math.min(top.height, page.viewportSize()!.height - top.y - 20);
        await touchSwipe(page, { x: top.x + top.width / 2, y: top.y + 12 }, down);
        await expect(open).toHaveCount(level);
        // Recorded each frame: never jumping back to where it was stepped back to.
        const trace = await open.last().evaluate(async (el) => {
          const widths: number[] = [];
          for (let frame = 0; frame < 30; frame++) {
            widths.push(el.getBoundingClientRect().width);
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
          return widths;
        });
        for (let i = 1; i < trace.length; i++) expect(trace[i]!).toBeGreaterThan(trace[i - 1]! - 0.5);
        const box = (await open.last().boundingBox())!;
        for (const key of ['x', 'y', 'width', 'height'] as const) {
          expect(Math.abs(box[key] - boxes[level - 1]![key]), key).toBeLessThan(1);
        }
      }
    });

    test('data-vaul-no-drag areas do not drag the drawer', async ({ page }) => {
      await page.goto('/playground?native');
      await page.waitForLoadState('networkidle');
      const card = page.locator('div.rounded-xl').filter({ hasText: 'data-vaul-no-drag' }).last();
      await card.getByRole('button').last().click();
      const area = page.locator('[data-vaul-drawer] [data-vaul-no-drag]').first();
      await area.waitFor();
      const content = page.locator('[data-vaul-drawer][data-open]');
      await waitForRest(content);
      const rest = (await content.boundingBox())!;
      const box = (await area.boundingBox())!;
      await touchSwipe(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 200);
      await page.waitForTimeout(500);
      expect(Math.abs((await content.boundingBox())!.y - rest.y)).toBeLessThan(1.5);
    });
  });

  test.describe('drawers that need JavaScript keep it', () => {
    for (const path of ['/with-modal-false']) {
      test(path, async ({ page }) => {
        await page.goto(`${path}?native`);
        await openDrawer(page);
        await expect(page.getByTestId('content')).toHaveAttribute('data-driver', 'pointer');
      });
    }
  });
});

// The scroll stops at the open position, and only from there does Vaul's stretch move the drawer.
for (const title of ['Default drawer', 'From the top', 'From the left', 'From the right']) {
  test(`${title}: the scroll range ends at the open position`, async ({ page, browserName }) => {
    // Blink drives side and top drawers from JavaScript; see below.
    test.skip(browserName === 'chromium' && title !== 'Default drawer', 'Native scrolling in WebKit only');
    await page.goto('/playground?native&clean');
    await page.waitForLoadState('networkidle');
    const card = page
      .locator('div.rounded-xl')
      .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    await card.first().getByRole('button').last().click();
    const drawer = page.locator('[data-vaul-drawer][data-open]').last();
    await expect(drawer).toHaveAttribute('data-driver', 'scroll-snap');
    await waitForRest(drawer);
    const result = await drawer.evaluate((el) => {
      const host = el.closest<HTMLElement>('[data-slot="drawer-viewport"]')!;
      const open = host.scrollTop;
      host.scrollTop = open + 200;
      const max = host.scrollTop;
      host.scrollTop = open;
      return {
        room: max - open,
        overscroll: getComputedStyle(host).overscrollBehaviorY,
        fill: el.style.getPropertyValue('--vaul-overscroll-fill'),
        color: getComputedStyle(el).backgroundColor,
        shadow: getComputedStyle(el, '::after').boxShadow,
      };
    });
    expect(result.room).toBe(0);
    // The browser's elastic overscroll would give way far more than Vaul's friction.
    expect(result.overscroll).toBe('none');
    expect(result.fill).toBe(result.color);
    expect(result.shadow).toContain(result.color);
  });
}

test('pulling up and reversing leaves no transform behind, and a swipe down still closes it', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Trusted touch input requires Chromium');
  await page.goto('/playground?native&clean#gestures');
  await page.waitForLoadState('networkidle');
  const card = page.locator('#gestures div.rounded-xl').filter({ hasText: 'Drag tracking and release' }).last();
  await card.getByRole('button', { name: 'Open' }).tap();
  const drawer = page.locator('[data-vaul-drawer][data-open]');
  await expect(drawer).toHaveAttribute('data-driver', 'scroll-snap');
  await waitForRest(drawer);
  const box = (await drawer.boundingBox())!;
  const from = { x: 155, y: Math.round(box.y) + 260 };
  const travel = async () => box.y - (await drawer.boundingBox())!.y;
  // Down, then back up past the press point, without lifting.
  const client = await touchSwipe(page, from, 110, { ms: 220, release: false });
  await expect.poll(travel).toBeLessThan(-60);
  for (const pull of [-60, 0, 90, 180]) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: from.x, y: from.y - pull }],
    });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(travel).toBeCloseTo(0, 0);
  const styles = await drawer.evaluate((el) => {
    const host = el.parentElement!;
    return [host.style.transform, el.getAnimations().filter((a) => a.timeline === document.timeline).length];
  });
  expect(styles).toEqual(['', 0]);
  // Straight up, from rest: Vaul's friction, about 26px for 200px, not the browser's give.
  const up = await touchSwipe(page, from, -200, { ms: 200, release: false });
  expect(await travel()).toBeGreaterThan(18);
  expect(await travel()).toBeLessThan(34);
  await up.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(travel).toBeCloseTo(0, 0);
  await page.waitForTimeout(300);
  await touchSwipe(page, from, 205, { ms: 135 });
  await expect(drawer).toBeHidden();
});

test('a pan starting above a blurred input drawer cannot drag it', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Trusted vertical pan');
  await page.goto('/playground?native&clean#forms');
  await page.waitForLoadState('networkidle');
  await page.locator('#forms div.rounded-xl').first().getByRole('button', { name: 'Open', exact: true }).first().tap();
  const content = page.locator('[data-vaul-drawer][data-open]').last();
  await waitForRest(content);
  const field = content.locator('input');
  await field.tap();
  await field.blur();
  const { x, y, width } = (await content.boundingBox())!;
  const box = (await field.boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const drag = await touchSwipe(page, from, y - from.y - 30, { ms: 260, release: false });
  expect(Math.abs((await content.boundingBox())!.y - y)).toBeLessThan(1);
  await drag.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const start = { x: x + width / 2, y: y - 120 };
  const client = await touchSwipe(page, start, 90, { ms: 260, release: false, client: drag });
  expect(Math.abs((await content.boundingBox())!.y - y)).toBeLessThan(1);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.touchscreen.tap(start.x, start.y);
  await expect(content).toBeHidden();
});

for (const edge of ['bottom', 'top', 'left', 'right'] as const) {
  test(`${edge} tracks the swipe toward its edge and dismisses`, async ({ page, browserName }) => {
    await page.goto('/playground?native&clean#directions');
    await page.waitForLoadState('networkidle');
    const card = page
      .locator('#directions div.rounded-xl')
      .filter({ hasText: 'From the ' + edge })
      .last();
    const trigger = card.getByRole('button', { name: 'Open' });
    await trigger.tap();
    const content = page.locator('[data-vaul-drawer][data-open]').last();
    const host = page
      .locator('[data-slot="drawer-viewport"]')
      .filter({ has: page.locator('[data-vaul-drawer][data-open]') })
      .last();
    if (browserName === 'chromium' && edge !== 'bottom') {
      // Blink applies momentum in screen coordinates to a transformed scroller.
      await expect(content).toHaveAttribute('data-driver', 'pointer');
      await waitForRest(content);
      const box = (await content.boundingBox())!;
      const horizontal = edge === 'left' || edge === 'right';
      const sign = edge === 'left' || edge === 'top' ? -1 : 1;
      const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      if (horizontal) {
        const area = content.locator('.overflow-y-auto').first();
        await touchSwipe(page, from, -140);
        await expect.poll(() => area.evaluate((el) => el.scrollTop)).toBeGreaterThan(50);
      }
      const cdp = await page.context().newCDPSession(page);
      const x = horizontal ? (sign === 1 ? box.x + 40 : box.x + box.width - 40) : from.x;
      const y = horizontal ? from.y : box.y + box.height - 40;
      for (let i = 0; i <= 12; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: i ? 'touchMove' : 'touchStart',
          touchPoints: [{ x: horizontal ? x + sign * i * 20 : x, y: horizontal ? y : y - i * 20 }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(content).toBeHidden();
      return;
    }
    const sheet = host.locator(':scope > [data-driver="scroll-snap"]');
    await expect(sheet).toBeVisible();
    await waitForRest(sheet);
    const horizontal = edge === 'left' || edge === 'right';
    const sign = edge === 'left' || edge === 'top' ? -1 : 1;
    const distance = async () =>
      content.evaluate((el, edge) => {
        const b = el.getBoundingClientRect();
        return { top: -b.y, bottom: b.bottom - innerHeight, left: -b.x, right: b.right - innerWidth }[edge];
      }, edge);
    const box = (await content.boundingBox())!;
    const size = horizontal ? box.width : box.height;
    const resting = await distance();
    expect(Math.abs(resting)).toBeLessThan(1);
    const full = await host.evaluate((el) => el.scrollTop);
    expect(full).toBeCloseTo(Math.round(size) + 120, 0);
    // Compare equal distances along the scroll axis, independently of
    // browser gesture recognition. The overlay follows the same timeline.
    await host.evaluate((el) => {
      el.dispatchEvent(new Event('touchstart'));
      el.style.scrollSnapType = 'none';
      el.scrollTop -= 90;
    });
    await expect.poll(distance).toBeCloseTo(resting + 90, 0);
    await expect
      .poll(() =>
        page
          .locator('[data-vaul-overlay][data-open]')
          .last()
          .evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBeCloseTo(1 - 90 / size, 1);
    await host.evaluate((el, full) => {
      el.scrollTop = full;
      el.style.scrollSnapType = 'y mandatory';
      el.dispatchEvent(new Event('touchend'));
    }, full);
    await expect.poll(distance).toBeCloseTo(resting, 0);
    // Pull away from the closed edge, reverse, and release at rest.
    const pull = await content.evaluate(
      (el, { horizontal, sign }) => {
        const box = el.getBoundingClientRect();
        const finger = (type: string, amount: number) => {
          const touch = {
            clientX: box.x + box.width / 2 - (horizontal ? sign * amount : 0),
            clientY: box.y + box.height / 2 - (horizontal ? 0 : sign * amount),
            target: el,
            identifier: 1,
          };
          const event = new Event(type, { bubbles: true, cancelable: true });
          Object.assign(event, { touches: type === 'touchcancel' ? [] : [touch], changedTouches: [touch] });
          el.dispatchEvent(event);
          const b = el.getBoundingClientRect();
          return sign * (horizontal ? box.x - b.x : box.y - b.y);
        };
        finger('touchstart', 0);
        const movement = [100, 200, 100].map((d) => finger('touchmove', d));
        movement.push(finger('touchcancel', 100));
        return movement;
      },
      { horizontal, sign },
    );
    // Past the open position it stretches with Vaul's friction: each pixel moves it less, and
    // reversing undoes the stretch. Letting go starts from where it was.
    const dampen = (d: number) => 8 * (Math.log(d + 1) - 2);
    [100, 200, 100, 100].forEach((d, i) => expect(pull[i]).toBeCloseTo(dampen(d), 0));
    await expect.poll(distance).toBeCloseTo(resting, 0);
    // Simulate native snap completion. The SDK should be open through
    // finger-up and dismiss only after the viewport has moved offscreen.
    await host.evaluate((el) => {
      el.dispatchEvent(new Event('touchstart'));
      el.dispatchEvent(new Event('touchmove'));
      el.style.scrollSnapType = 'none';
      el.scrollTop = 180;
      el.dispatchEvent(new Event('scroll'));
    });
    await expect(content).toHaveAttribute('data-open', '');
    await host.evaluate((el) => {
      el.dispatchEvent(new Event('touchend'));
      el.scrollTop = 0;
      el.dispatchEvent(new Event('scrollend'));
    });
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

test.describe('Snap points scroll natively', () => {
  // The page's 355px stop doesn't fit under the full-height one on a landscape phone.
  test.skip(({ viewport }) => (viewport?.height ?? 0) < 500, 'Snap points need a taller viewport');

  const index = (page: Page) => page.getByTestId('active-snap-index');
  const dragFrom = async (page: Page, dy: number, client: CDPSession) => {
    const box = (await page.getByTestId('content').boundingBox())!;
    await touchSwipe(page, { x: 40, y: box.y + 60 }, dy, { ms: 400, client });
    await waitForRest(page.getByTestId('content'));
  };

  test.beforeEach(async ({ page }) => {
    await page.goto('/with-snap-points?native');
    await page.getByTestId('trigger').click();
    await waitForRest(page.getByTestId('content'));
  });

  test('a bottom drawer with snap points moves by native scrolling', async ({ page }) => {
    await expect(page.getByTestId('content')).toHaveAttribute('data-driver', 'scroll-snap');
    await expect(index(page)).toHaveText('0');
  });

  test('below the last stop, taps around the drawer reach the page', async ({ page }) => {
    const target = await page.evaluate(() => {
      const el = document.elementFromPoint(innerWidth / 2, 60);
      return el?.closest('[data-slot="drawer-viewport"]') ? 'viewport' : el?.tagName;
    });
    expect(target).toBe('DIV');
    await page.touchscreen.tap(20, 60);
    await expect(page.getByTestId('content')).toBeVisible();
    await expect(page.locator('[inert]')).toHaveCount(0);
  });

  test('slow drags step through the stops and close from the first', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Trusted touch input requires Chromium');
    const client = await page.context().newCDPSession(page);
    await dragFrom(page, -180, client);
    await expect(index(page)).toHaveText('1');
    // The scroll-linked dimming starts at this stop, not a little below it.
    const overlay = page.locator('[data-vaul-overlay]');
    expect(await overlay.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(0.002);
    await dragFrom(page, -300, client);
    await expect(index(page)).toHaveText('2');
    // Dimmed at the last stop, the page is blocked again and a tap on it closes the drawer.
    await expect(page.locator('[data-vaul-overlay]')).toHaveAttribute('data-vaul-snap-points-overlay', 'true');
    await dragFrom(page, 250, client);
    await expect(index(page)).toHaveText('1');
    await dragFrom(page, 180, client);
    await expect(index(page)).toHaveText('0');
    const box = (await page.getByTestId('content').boundingBox())!;
    await touchSwipe(page, { x: 40, y: box.y + 60 }, 150, { ms: 400, client });
    await expect(page.getByTestId('content')).toBeHidden();
  });

  test('at the last stop, a tap on the dimmed page closes it', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Trusted touch input requires Chromium');
    const client = await page.context().newCDPSession(page);
    const box = (await page.getByTestId('content').boundingBox())!;
    await touchSwipe(page, { x: 40, y: box.y + 60 }, -320, { ms: 60, client });
    await waitForRest(page.getByTestId('content'));
    await expect(index(page)).toHaveText('2');
    await page.touchscreen.tap(20, 10);
    await expect(page.getByTestId('content')).toBeHidden();
  });
});
