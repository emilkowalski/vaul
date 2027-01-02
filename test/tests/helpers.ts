import { expect, type Locator, type Page } from '@playwright/test';
import { waitForRest } from '../../packages/conformance/src/gestures';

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
