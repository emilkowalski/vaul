import { expect, test, type Page } from '@playwright/test';
import { swipe } from './gesture';
import { openDrawer, pointerFor, waitForRest } from './helpers';

const log = (page: Page) => page.getByTestId('log').locator('li').allTextContents();

test.beforeEach(async ({ page }) => {
  await page.goto('/compat-3');
});

test('one outside press runs onPointerDownOutside once, with the pressed element as target', async ({ page }) => {
  await openDrawer(page, 'press-trigger', 'press-content');
  await page.mouse.click(10, 10);
  await page.waitForTimeout(300);
  expect(await log(page)).toEqual(['outside:press-overlay']);
  // Prevented on pointerdown, so the rest of the press doesn't close it either.
  await expect(page.getByTestId('press-content')).toBeVisible();
});

test('a drawer anchored with right-0 sits against the right edge', async ({ page }) => {
  await openDrawer(page, 'corner-trigger', 'corner-content');
  const content = page.getByTestId('corner-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  expect(Math.round(box.x + box.width)).toBe(page.viewportSize()!.width);
});

test('an inline bottom inset becomes one gap, not two', async ({ page }) => {
  await openDrawer(page, 'inline-trigger', 'inline-content');
  const content = page.getByTestId('inline-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  expect(Math.round(page.viewportSize()!.height - (box.y + box.height))).toBe(32);
});

test('autoFocus skips hidden fields', async ({ page }) => {
  await openDrawer(page, 'autofocus-trigger', 'autofocus-content');
  await expect(page.getByTestId('autofocus-visible')).toBeFocused();
});

test("a non-modal drawer's onOpenAutoFocus can focus the page", async ({ page }) => {
  await openDrawer(page, 'page-focus-trigger', 'page-focus-content');
  await page.waitForTimeout(300);
  await expect(page.getByTestId('page-button')).toBeFocused();
});

test('onCloseAutoFocus runs when an open drawer is unmounted', async ({ page }) => {
  await openDrawer(page, 'unmount-trigger', 'unmount-content');
  await page.getByTestId('unmount-now').click();
  await expect.poll(() => log(page)).toEqual(['closeAutoFocus']);
});

test('a decorative handle calls its onClick', async ({ page }) => {
  await openDrawer(page, 'handle-trigger', 'handle-content');
  await page.getByTestId('handle').click({ force: true });
  await expect.poll(() => log(page)).toEqual(['handle']);
});

test("Portal container={null} renders into body, over the root's container", async ({ page }) => {
  await openDrawer(page, 'null-trigger', 'null-content');
  expect(await page.getByTestId('null-content').evaluate((el) => !!el.closest('[data-testid=box]'))).toBe(false);
});

test.describe('In a shadow root', () => {
  test('presses and focus inside the drawer are not outside', async ({ page }) => {
    await page.getByTestId('shadow-trigger').click();
    await waitForRest(page.getByTestId('shadow-content'));
    await page.getByTestId('shadow-button').click();
    await page.getByTestId('shadow-button').focus();
    await page.waitForTimeout(200);
    expect(await log(page)).toEqual([]);
  });

  test('a handleOnly drawer drags by its handle', async ({ page }, testInfo) => {
    // UI SDK's touch listener reads `event.target` on the document, which is the shadow host.
    test.fixme(pointerFor(testInfo) === 'touch', 'Touch drags inside shadow roots need a UI SDK fix');
    await page.getByTestId('shadow-trigger').click();
    const content = page.getByTestId('shadow-content');
    await waitForRest(content);
    const height = (await content.boundingBox())!.height;
    await swipe(page, page.getByTestId('shadow-handle'), { dy: height * 0.8, pointer: pointerFor(testInfo) });
    await expect(content).toBeHidden();
  });
});
