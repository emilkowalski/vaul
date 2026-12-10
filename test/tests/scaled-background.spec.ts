import { expect, test } from '@playwright/test';
import { openDrawer, waitForRest } from './helpers';

test.describe('Scaled background', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/with-scaled-background');
  });

  test('scales and rounds the wrapper while open', async ({ page }) => {
    const wrapper = page.locator('[data-vaul-drawer-wrapper]');
    await openDrawer(page);
    const style = await wrapper.evaluate((el) => {
      const computed = getComputedStyle(el);
      return { transform: computed.transform, radius: computed.borderTopLeftRadius, origin: computed.transformOrigin };
    });
    const width = page.viewportSize()!.width;
    const scale = Number(style.transform.match(/matrix\(([^,]+)/)?.[1]);
    expect(scale).toBeCloseTo((width - 26) / width, 3);
    expect(style.radius).toBe('8px');
    expect(style.origin.startsWith(`${width / 2}px 0px`) || style.origin.endsWith('0px')).toBe(true);
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  });

  test('cleans up after closing', async ({ page }) => {
    const wrapper = page.locator('[data-vaul-drawer-wrapper]');
    const bodyBackground = await page.locator('body').evaluate((el) => el.style.background);
    await openDrawer(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('content')).toBeHidden();
    await expect.poll(() => wrapper.evaluate((el) => getComputedStyle(el).transform)).toBe('none');
    await expect.poll(() => wrapper.evaluate((el) => el.getAttribute('style') ?? '')).toBe('');
    expect(await page.locator('body').evaluate((el) => el.style.background)).toBe(bodyBackground);
  });

  for (const direction of ['top', 'left', 'right'] as const) {
    test(`scales the wrapper for a ${direction} drawer`, async ({ page }) => {
      await page.locator('select').selectOption(direction);
      await openDrawer(page);
      await waitForRest(page.locator('[data-vaul-drawer]'));
      const transform = await page
        .locator('[data-vaul-drawer-wrapper]')
        .evaluate((el) => getComputedStyle(el).transform);
      expect(transform).not.toBe('none');
    });
  }
});
