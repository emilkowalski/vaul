import { expect, test, type Page } from '@playwright/test';
import { waitForRest } from '../../packages/conformance/src/gestures';
import { openDrawer } from './helpers';

const log = (page: Page) => page.getByTestId('log').locator('li').allTextContents();

test.beforeEach(async ({ page }) => {
  await page.goto('/compat-2');
});

test('a floating drawer keeps its offsets from the edges', async ({ page }) => {
  await openDrawer(page, 'floating-trigger', 'floating-content');
  const content = page.getByTestId('floating-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(Math.round(viewport.height - (box.y + box.height))).toBe(32);
  expect(Math.round(viewport.width - (box.x + box.width))).toBe(32);
  expect(Math.round(box.width)).toBe(240);
  // Closing still takes it all the way off screen.
  await page.keyboard.press('Escape');
  await expect(content).toBeHidden();
});

test('focus chosen in onOpenAutoFocus and onCloseAutoFocus is kept', async ({ page }) => {
  await openDrawer(page, 'focus-trigger', 'focus-content');
  await expect(page.getByTestId('focus-second')).toBeFocused();
  await page.getByTestId('focus-close').click();
  await expect(page.getByTestId('focus-content')).toBeHidden();
  await expect(page.getByTestId('outside')).toBeFocused();
});

test('onCloseAutoFocus runs when a controlled drawer closes, not when a close is refused', async ({ page }) => {
  // From the keyboard, so the opener has focus in every browser. Retried until the page hydrates.
  await expect(async () => {
    await page.getByTestId('controlled-open').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('controlled-content')).toBeVisible({ timeout: 1000 });
  }).toPass();
  await waitForRest(page.getByTestId('controlled-content'));
  await page.keyboard.press('Escape');
  await expect.poll(() => log(page)).toEqual(['request']);
  await page.waitForTimeout(200);
  await expect(page.getByTestId('controlled-content')).toBeVisible();
  await page.getByTestId('controlled-close').click();
  await expect(page.getByTestId('controlled-content')).toBeHidden();
  await expect.poll(() => log(page)).toEqual(['request', 'closeAutoFocus']);
  // No Drawer.Trigger: focus goes back to what opened it.
  await expect(page.getByTestId('controlled-open')).toBeFocused();
});

test('a shadow root works as the portal container', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.getByTestId('shadow-trigger').click();
  await expect(page.getByTestId('shadow-content')).toBeVisible();
  expect(
    await page.evaluate(
      () => !!document.getElementById('shadow-host')!.shadowRoot!.querySelector('[data-testid=shadow-content]'),
    ),
  ).toBe(true);
  expect(errors).toEqual([]);
});

test("the portal's container wins over the root's", async ({ page }) => {
  await openDrawer(page, 'boxes-trigger', 'boxes-content');
  expect(await page.getByTestId('boxes-content').evaluate((el) => !!el.closest('[data-testid=portal-box]'))).toBe(true);
});

test('a scaled wrapper mounted after the drawer root is still scaled', async ({ page }) => {
  await page.getByTestId('mount-wrapper').click();
  await openDrawer(page, 'scale-trigger', 'scale-content');
  await waitForRest(page.getByTestId('scale-content'));
  const transform = await page.getByTestId('wrapper').evaluate((el) => getComputedStyle(el).transform);
  expect(transform).not.toBe('none');
});

test("v1's floating side drawer keeps its 8px gap", async ({ page }) => {
  await openDrawer(page, 'side-trigger', 'side-content');
  const content = page.getByTestId('side-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(Math.round(box.y)).toBe(8);
  expect(Math.round(viewport.height - (box.y + box.height))).toBe(8);
  expect(Math.round(viewport.width - (box.x + box.width))).toBe(8);
});

test('a hover tooltip inside a drawer shows above it', async ({ page, hasTouch }) => {
  test.skip(hasTouch, 'Hover only');
  await openDrawer(page, 'tooltip-trigger', 'tooltip-content');
  // Long enough that opening the drawer no longer counts as an interaction inside it.
  await page.waitForTimeout(2500);
  await page.getByTestId('tooltip-anchor').hover();
  const tooltip = page.getByTestId('tooltip');
  await expect(tooltip).toBeVisible();
  const box = (await tooltip.boundingBox())!;
  const hit = await page.evaluate(
    ([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-testid=tooltip]'),
    [box.x + box.width / 2, box.y + box.height / 2],
  );
  expect(hit).toBe(true);
});

test('Portal container={null} renders into body', async ({ page }) => {
  await openDrawer(page, 'null-trigger', 'null-content');
  expect(await page.getByTestId('null-content').evaluate((el) => !!el.closest('form'))).toBe(false);
});

test("a drawer in a shadow root gets Vaul's and UI SDK's styles", async ({ page }) => {
  await page.getByTestId('shadow-trigger').click();
  const content = page.getByTestId('shadow-content');
  await waitForRest(content);
  const overlay = (await page.getByTestId('shadow-overlay').boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(Math.round(overlay.width)).toBe(viewport.width);
  expect(Math.round(overlay.height)).toBe(viewport.height);
  const handle = await page.getByTestId('shadow-handle').evaluate((el) => {
    const style = getComputedStyle(el);
    return [style.height, style.backgroundColor];
  });
  expect(handle).toEqual(['5px', 'rgb(226, 226, 228)']);
  const box = (await content.boundingBox())!;
  expect(Math.round(box.y + box.height)).toBe(viewport.height);
});
