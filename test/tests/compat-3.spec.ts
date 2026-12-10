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

test('resizing while open keeps animations inside the drawer running', async ({ page }) => {
  await openDrawer(page, 'animated-trigger', 'animated-content');
  await page.waitForTimeout(1000);
  const time = () => page.getByTestId('animated').evaluate((el) => Number(el.getAnimations()[0]?.currentTime ?? 0));
  const before = await time();
  const viewport = page.viewportSize()!;
  await page.setViewportSize({ width: viewport.width - 40, height: viewport.height - 40 });
  await page.waitForTimeout(300);
  expect(await time()).toBeGreaterThan(before);
  // The offsets still apply at the new size.
  const box = (await page.getByTestId('animated-content').boundingBox())!;
  expect(Math.round(viewport.height - 40 - (box.y + box.height))).toBe(16);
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

test.describe('A web component inside the drawer', () => {
  test('a drag on its no-drag area keeps the drawer open', async ({ page }, testInfo) => {
    test.skip(
      pointerFor(testInfo) === 'touch',
      'UI SDK reads touch targets at the document, see the shadow-root fixme',
    );
    await openDrawer(page, 'component-trigger', 'component-content');
    const content = page.getByTestId('component-content');
    await waitForRest(content);
    const pad = (await page.getByTestId('pad').boundingBox())!;
    await page.mouse.move(pad.x + pad.width / 2, pad.y + 10);
    await page.mouse.down();
    for (let step = 1; step <= 10; step++) await page.mouse.move(pad.x + pad.width / 2, pad.y + 10 + step * 40);
    await page.mouse.up();
    await page.waitForTimeout(600);
    await expect(content).toBeVisible();
  });

  test('pressing and focusing inside it are not outside', async ({ page }) => {
    await openDrawer(page, 'component-trigger', 'component-content');
    await page.getByTestId('pad-button').click();
    await page.waitForTimeout(200);
    expect(await log(page)).toEqual([]);
  });
});

test('a drawer mounted open calls onCloseAutoFocus once, on close', async ({ page }) => {
  await page.getByTestId('mount-open').click();
  const content = page.getByTestId('mounted-open-content');
  await waitForRest(content);
  await page.waitForTimeout(200);
  expect(await log(page)).toEqual([]);
  await page.getByTestId('mounted-open-close').click();
  await expect(content).toBeHidden();
  await expect.poll(() => log(page)).toEqual(['mountedOpen:closeAutoFocus']);
});

test("v1's unitless snap points are pixels", async ({ page }) => {
  await openDrawer(page, 'unitless-trigger', 'unitless-content');
  const content = page.getByTestId('unitless-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  expect(Math.round(page.viewportSize()!.height - box.y)).toBe(200);
  await expect(page.getByTestId('unitless-snap')).toHaveText('200');
});

test('a percentage bottom inset is a share of the screen height', async ({ page }) => {
  await openDrawer(page, 'percent-trigger', 'percent-content');
  const content = page.getByTestId('percent-content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  const height = page.viewportSize()!.height;
  expect(Math.abs(height - (box.y + box.height) - height * 0.1)).toBeLessThan(1.5);
});

test('autoFocus skips fields in a disabled fieldset, and onOpenAutoFocus targets the content', async ({ page }) => {
  await openDrawer(page, 'fieldset-trigger', 'fieldset-content');
  await expect(page.getByTestId('fieldset-enabled')).toBeFocused();
  await expect.poll(() => log(page)).toEqual(['openAutoFocus:fieldset-content']);
});
