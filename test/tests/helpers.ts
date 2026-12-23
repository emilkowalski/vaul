import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';

/** Whether the project emulates a touch screen, which decides how gestures are sent. */
export const pointerFor = (testInfo: TestInfo) => (testInfo.project.use.hasTouch ? 'touch' : 'mouse');

/**
 * Waits until the drawer has settled: no pending or running animations (a freshly
 * created animation is briefly `paused` before it starts), no drag in progress,
 * and the same position on two consecutive frames.
 */
export async function waitForRest(locator: Locator) {
  await expect
    .poll(
      () =>
        locator.evaluate(async (el) => {
          const busy = () =>
            // Scroll-linked animations (the scroll-snap driver's) never finish; only timed ones count.
            el
              .getAnimations()
              .some(
                (a) =>
                  (!a.timeline || a.timeline instanceof DocumentTimeline) &&
                  (a.playState === 'running' || a.playState === 'paused' || a.pending),
              ) ||
            el.hasAttribute('data-dragging') ||
            el.hasAttribute('data-starting-style') ||
            el.hasAttribute('data-ending-style');
          if (busy()) return false;
          const before = el.getBoundingClientRect();
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const after = el.getBoundingClientRect();
          return !busy() && before.top === after.top && before.left === after.left;
        }),
      { timeout: 5000 },
    )
    .toBe(true);
}

export async function openDrawer(page: Page, trigger = 'trigger', content = 'content') {
  await expect(page.getByTestId(content)).toBeHidden();
  await page.getByTestId(trigger).click();
  await expect(page.getByTestId(content)).toBeVisible();
  await waitForRest(page.getByTestId(content));
}

// Count even a spring that UI SDK cancels and replaces before the next paint.
export function trackDrawerSprings(content: Locator) {
  return content.evaluateHandle((node) => {
    const starts: number[] = [];
    const animate = node.animate;
    node.animate = function (frames, options) {
      if (frames && !Array.isArray(frames) && frames.translate) starts.push(performance.now());
      return animate.call(this, frames, options);
    };
    return starts;
  });
}

/** The drawer's current `translate` along an axis, in px. */
export async function translateOf(locator: Locator, axis: 'x' | 'y' = 'y') {
  return locator.evaluate((el, axis) => {
    const [x = '0', y = '0'] = getComputedStyle(el).translate.split(' ');
    return parseFloat(axis === 'x' ? x : y) || 0;
  }, axis);
}

/** Collects console errors and uncaught exceptions, to assert a page stays clean. */
export function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text());
  });
  return errors;
}
