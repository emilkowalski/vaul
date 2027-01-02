import { expect, test } from '@playwright/test';
import { waitForRest } from '../../packages/conformance/src/gestures';
import { collectErrors, openDrawer } from './helpers';

// `/without-scaled-background` is a v1 page, unchanged: Portal, Overlay, asChild trigger,
// `fixed bottom-0` content classes and a `container`.
test.beforeEach(async ({ page }) => {
  await page.goto('/without-scaled-background');
});

test.describe('Base', () => {
  test('opens from the trigger as a labelled modal dialog', async ({ page }) => {
    await openDrawer(page);
    const dialog = page.getByRole('dialog', { name: 'Unstyled drawer for React.' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(page.getByTestId('trigger')).toHaveAttribute('aria-haspopup', 'dialog');
  });

  test('rests against the bottom edge at its own size', async ({ page }) => {
    await openDrawer(page);
    const box = (await page.getByTestId('content').boundingBox())!;
    const viewport = page.viewportSize()!;
    expect(Math.abs(box.y + box.height - viewport.height)).toBeLessThan(1);
    // v1 classes: `h-[96%] mt-24 fixed bottom-0 left-0 right-0`.
    expect(box.x).toBe(0);
    expect(Math.round(box.width)).toBe(viewport.width);
  });

  test('closes when the overlay is pressed', async ({ page }) => {
    await openDrawer(page);
    await page.mouse.click(10, 10);
    await expect(page.getByTestId('content')).toBeHidden();
  });

  test('closes with Drawer.Close', async ({ page }) => {
    await openDrawer(page);
    await page.getByTestId('drawer-close').click();
    await expect(page.getByTestId('content')).toBeHidden();
  });

  test('closes when controlled', async ({ page }) => {
    await openDrawer(page);
    await page.getByTestId('controlled-close').click();
    await expect(page.getByTestId('content')).toBeHidden();
  });

  test('closes on Escape and gives focus back to the trigger', async ({ page }) => {
    await openDrawer(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('content')).toBeHidden();
    await expect(page.getByTestId('trigger')).toBeFocused();
  });

  test('keeps Tab inside the drawer', async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit only tabs to links and buttons with a system setting');
    await openDrawer(page);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      const inside = await page.evaluate(() => !!document.activeElement?.closest('[data-vaul-drawer]'));
      expect(inside).toBe(true);
    }
  });

  test('makes the page behind inert while open', async ({ page }) => {
    await openDrawer(page);
    await expect(page.getByTestId('trigger')).toHaveAttribute('inert', '');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('content')).toBeHidden();
    await expect(page.getByTestId('trigger')).not.toHaveAttribute('inert', '');
  });

  test('keeps Radix-style data-state on its parts', async ({ page }) => {
    await expect(page.getByTestId('trigger')).toHaveAttribute('data-state', 'closed');
    await openDrawer(page);
    await expect(page.getByTestId('trigger')).toHaveAttribute('data-state', 'open');
    await expect(page.getByTestId('content')).toHaveAttribute('data-state', 'open');
    await expect(page.getByTestId('overlay')).toHaveAttribute('data-state', 'open');
    await expect(page.getByTestId('content')).toHaveAttribute('data-vaul-drawer-direction', 'bottom');
  });

  test('dims the page with the overlay', async ({ page }) => {
    await openDrawer(page);
    await expect(page.getByTestId('overlay')).toHaveCSS('opacity', '1');
  });

  test('survives opening and closing in quick succession', async ({ page }) => {
    const content = page.getByTestId('content');
    await page.getByTestId('trigger').click();
    await page.keyboard.press('Escape');
    await page.getByTestId('trigger').click();
    await expect(content).toBeVisible();
    await waitForRest(content);
    const box = (await content.boundingBox())!;
    expect(Math.abs(box.y + box.height - page.viewportSize()!.height)).toBeLessThan(1);
  });

  test('renders and opens without errors', async ({ page }) => {
    const errors = collectErrors(page);
    await page.reload();
    await openDrawer(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('content')).toBeHidden();
    expect(errors).toEqual([]);
  });
});

test.describe('Default open', () => {
  test('is open on load without sliding in', async ({ page }) => {
    await page.goto('/default-open');
    const content = page.getByTestId('content');
    await expect(content).toBeVisible();
    const running = await content.evaluate((el) => el.getAnimations().length);
    expect(running).toBe(0);
  });
});

test.describe('Controlled', () => {
  test('with only `open`, an overlay press leaves it open', async ({ page }) => {
    await page.goto('/controlled');
    await openDrawer(page);
    await page.mouse.click(10, 10);
    await page.waitForTimeout(600);
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('with `open` and `onOpenChange`, an overlay press closes it', async ({ page }) => {
    await page.goto('/controlled');
    await openDrawer(page, 'fully-controlled-trigger', 'fully-controlled-content');
    await page.mouse.click(10, 10);
    await expect(page.getByTestId('fully-controlled-content')).toBeHidden();
  });
});
