import { expect, test, type Page } from '@playwright/test';
import { waitForRest } from '../../packages/conformance/src/gestures';
import { openDrawer } from './helpers';

/** Records the springs started on the drawer, its overlay and the scaled page. */
async function recordSprings(page: Page) {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    const log: Array<{ on: string; property: string; easing: string; frames: number; first: string }> = [];
    Object.assign(window, { springs: log });
    Element.prototype.animate = function (keyframes, options) {
      const on = ['data-vaul-drawer', 'data-vaul-overlay', 'data-vaul-drawer-wrapper'].find((name) =>
        this.hasAttribute(name),
      );
      const [property, values] = Object.entries(keyframes ?? {})[0] ?? [];
      if (
        on &&
        property &&
        /translate|transform|opacity|--vaul-page-expand/.test(property) &&
        typeof options === 'object' &&
        !('timeline' in options) &&
        options.easing
      ) {
        const list = values as string[];
        log.push({ on, property, easing: options.easing ?? 'linear', frames: list.length, first: list[0]! });
      }
      return animate.call(this, keyframes, options);
    };
  });
}

for (const query of ['', '?native']) {
  // Safari can't run a `linear(…)` easing on the compositor, so an opening would drop frames.
  test(`opening animates with plain keyframes ${query}`, async ({ page }) => {
    await recordSprings(page);
    await page.goto(`/with-scaled-background${query}`);
    await openDrawer(page);
    const springs = await page.evaluate(
      () =>
        (
          window as unknown as {
            springs: Array<{ on: string; property: string; easing: string; frames: number; first: string }>;
          }
        ).springs,
    );
    for (const on of ['data-vaul-drawer', 'data-vaul-overlay', 'data-vaul-drawer-wrapper']) {
      const own = springs.filter((spring) => spring.on === on);
      expect(own.length, on).toBeGreaterThan(0);
      for (const spring of own) {
        expect(spring.easing, on).toBe('linear');
        expect(spring.frames, on).toBeGreaterThan(10);
      }
    }
    // The page behind follows a number rather than animating its transform. See background.tsx.
    const wrapper = springs.filter((spring) => spring.on === 'data-vaul-drawer-wrapper');
    expect(wrapper.map((spring) => spring.property)).toEqual(wrapper.map(() => '--vaul-page-expand'));
    // It rises from the edge of the screen, with no travel out of sight first.
    const height = await page.getByTestId('content').evaluate((el) => (el as HTMLElement).offsetHeight);
    const drawer = springs.find((spring) => spring.on === 'data-vaul-drawer')!;
    expect(parseFloat(drawer.first.split(' ')[1]!)).toBeLessThanOrEqual(height + 1);
  });
}

for (const [edge, query] of [
  ['bottom', ''],
  ['bottom', '?native'],
  ['top', '?native'],
  ['top', ''],
  ['left', ''],
  ['right', ''],
] as const) {
  test(`a floating drawer starts out of sight, gap included, from the ${edge} ${query}`, async ({ page }, testInfo) => {
    test.skip(edge === 'top' && !!query && !testInfo.project.use.hasTouch, 'Top drawers only scroll natively on iOS');
    if (edge === 'top' && query) {
      await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
    }
    await page.goto(`/with-scaled-background${query}`);
    // More than the 120px below the screen or 32px to either side that UI SDK starts from.
    const inset =
      edge === 'left' || edge === 'right' ? 'left: auto; right: auto; width' : 'top: auto; bottom: auto; height';
    await page.addStyleTag({
      content: `[data-vaul-drawer].fixed { ${inset}: 180px; ${edge}: 160px; }`,
    });
    if (edge !== 'bottom') await page.locator('select').selectOption(edge);
    await page.waitForLoadState('networkidle');
    const shown = await page.getByTestId('trigger').evaluate(async (trigger: HTMLElement, edge) => {
      trigger.click();
      for (let frame = 0; frame < 20; frame++) {
        await new Promise(requestAnimationFrame);
        const el = document.querySelector<HTMLElement>('[data-vaul-drawer]');
        const spring = el?.getAnimations().find((a) => (a.effect as KeyframeEffect).getKeyframes()[0]?.translate);
        if (!el || !spring) continue;
        // Where it waits for its first frame.
        spring.pause();
        spring.currentTime = 0;
        const { top, bottom, left, right } = el.getBoundingClientRect();
        spring.play();
        return { top: bottom, bottom: innerHeight - top, left: right, right: innerWidth - left }[edge];
      }
      return NaN;
    }, edge);
    expect(Math.abs(shown)).toBeLessThan(2);
    const content = page.getByTestId('content');
    await waitForRest(content);
    const box = (await content.boundingBox())!;
    const { width, height } = page.viewportSize()!;
    const gap = { top: box.y, bottom: height - box.y - box.height, left: box.x, right: width - box.x - box.width }[
      edge
    ];
    expect(Math.abs(gap - 160)).toBeLessThan(2);
    const remaining = await content.evaluate(async (el, edge) => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      for (let frame = 0; frame < 20; frame++) {
        await new Promise(requestAnimationFrame);
        const spring = el.getAnimations().find((a) => (a.effect as KeyframeEffect).getKeyframes()[0]?.translate);
        if (!spring) continue;
        spring.currentTime = Number(spring.effect!.getTiming().duration) - 1;
        const { top, bottom, left, right } = el.getBoundingClientRect();
        return { top: bottom, bottom: innerHeight - top, left: right, right: innerWidth - left }[edge];
      }
      return NaN;
    }, edge);
    expect(remaining).toBeLessThan(2);
  });
}

test('Escape during entry closes from the current position', async ({ page }) => {
  await page.goto('/with-scaled-background');
  await page.waitForLoadState('networkidle');
  const content = page.getByTestId('content');
  // Pause in the page. A round trip to the runner can outlast the entire entry on WebKit.
  const start = await page.getByTestId('trigger').evaluate(async (trigger: HTMLElement) => {
    trigger.click();
    for (let frame = 0; frame < 10; frame++) {
      await new Promise(requestAnimationFrame);
      const el = document.querySelector('[data-vaul-drawer]');
      const animation = el
        ?.getAnimations()
        .find((item) => (item.effect as KeyframeEffect).getKeyframes().some((frame) => frame.translate));
      if (!el || !animation || Number(animation.currentTime) < 16) continue;
      animation.pause();
      animation.currentTime = 65;
      return el.getBoundingClientRect().top;
    }
    throw new Error('Missing opening animation');
  });
  const position = await content.evaluateHandle((el) => {
    const frames: number[] = [];
    const watch = new MutationObserver(() => {
      if (el.hasAttribute('data-open')) return;
      frames.push(el.getBoundingClientRect().top);
      watch.disconnect();
    });
    watch.observe(el, { attributes: true, attributeFilter: ['data-open'] });
    return frames;
  });
  await page.keyboard.press('Escape');
  await expect(content).toBeHidden();
  const values = await position.jsonValue();
  expect(values).toHaveLength(1);
  expect(Math.abs(values[0] - start)).toBeLessThan(3);
});

test('a caller can animate translate independently of the drawer spring', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
  await page.goto('/with-scaled-background');
  await openDrawer(page);
  const { positions, delay } = await page.getByTestId('content').evaluate((node) => {
    const animation = node.animate(
      { translate: ['0px 900px', '0px 0px'] },
      { duration: 500, easing: 'linear(0,0.5,1)', fill: 'both' },
    );
    animation.pause();
    const now = Number(document.timeline.currentTime);
    animation.startTime = now;
    const delay = Number(animation.startTime) - now;
    const positions = (animation.effect as KeyframeEffect).getKeyframes().map((frame) => frame.translate);
    animation.cancel();
    return { positions, delay };
  });
  // Firefox rounds the two clocks slightly differently. A drawer spring would add a full frame.
  expect(Math.abs(delay)).toBeLessThan(1);
  expect(positions).toHaveLength(2);
  expect(positions[0]).toContain('900px');
});

for (const query of ['', '?native']) {
  test(`an unrelated animation already in progress does not hold a closed drawer open ${query}`, async ({ page }) => {
    await page.goto(`/with-scaled-background${query}`);
    await openDrawer(page);
    const content = page.getByTestId('content');
    await content.evaluate(async (node) => {
      const color = node.animate({ color: ['red', 'black'] }, 10000);
      await color.ready;
      // WebKit can resolve ready and run a frame at the same timestamp.
      // Animations starting on the closing frame count as exit animations.
      while (color.currentTime === 0) await new Promise(requestAnimationFrame);
    });
    await page.keyboard.press('Escape');
    await expect(content).toHaveCount(0, { timeout: 2500 });
  });
}
