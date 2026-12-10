import { expect, test } from '@playwright/test';
import { swipe } from './gesture';
import { openDrawer, pointerFor, waitForRest } from './helpers';

const scaleOf = (transform: string) => {
  if (transform === 'none') return 1;
  return Number(transform.match(/matrix\(([^,]+)/)?.[1] ?? 1);
};

test.describe('Nested drawers', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/nested-drawers');
    await openDrawer(page);
    await page.getByTestId('nested-trigger').click();
    await expect(page.getByTestId('nested-content')).toBeVisible();
    await waitForRest(page.getByTestId('nested-content'));
    await waitForRest(page.getByTestId('content'));
  });

  test('steps the parent back while the child is open', async ({ page }) => {
    const parent = page.getByTestId('content');
    const transform = await parent.evaluate((el) => getComputedStyle(el).transform);
    const scale = scaleOf(transform);
    const width = page.viewportSize()!.width;
    // v1 scaled the parent by (width - 16) / width and nudged it up 16px.
    expect(scale).toBeCloseTo((width - 16) / width, 3);
    const translateY = Number(transform.match(/matrix\((?:[^,]+,){5}\s*([^)]+)\)/)?.[1]);
    expect(translateY).toBeCloseTo(-16 * scale, 0);
  });

  test('Escape closes only the nested drawer', async ({ page }) => {
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('nested-content')).toBeHidden();
    await expect(page.getByTestId('content')).toBeVisible();
    await waitForRest(page.getByTestId('content'));
    const transform = await page.getByTestId('content').evaluate((el) => getComputedStyle(el).transform);
    expect(scaleOf(transform)).toBeCloseTo(1, 3);
  });

  test('Close inside the nested drawer closes only that drawer', async ({ page }) => {
    await page.getByTestId('nested-close').click();
    await expect(page.getByTestId('nested-content')).toBeHidden();
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('swiping the nested drawer closes it and leaves the parent open', async ({ page }, testInfo) => {
    const nested = page.getByTestId('nested-content');
    await swipe(page, nested, { dy: 450, duration: 400, at: { x: 40, y: 200 }, pointer: pointerFor(testInfo) });
    await expect(nested).toBeHidden();
    await expect(page.getByTestId('content')).toBeVisible();
  });
});
