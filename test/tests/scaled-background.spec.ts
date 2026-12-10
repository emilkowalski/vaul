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
      return { transform: computed.transform, clip: computed.clipPath, origin: computed.transformOrigin };
    });
    const width = page.viewportSize()!.width;
    const scale = Number(style.transform.match(/matrix\(([^,]+)/)?.[1]);
    expect(scale).toBeCloseTo((width - 26) / width, 3);
    expect(style.clip).toContain('round 8px');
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

test.describe('Scaled background on a scrolled page', () => {
  test('the page on screen stays in place, scaled from the top of the screen', async ({ page }) => {
    await page.goto('/playground');
    const heading = page.getByRole('heading', { name: 'Scaled background', exact: true });
    const trigger = page.locator('div.rounded-xl').filter({ has: heading }).getByRole('button').last();
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    await trigger.scrollIntoViewIfNeeded();
    await page.waitForTimeout(300);
    const scrollBefore = await page.evaluate(() => scrollY);
    expect(scrollBefore).toBeGreaterThan(2000);
    const before = (await trigger.boundingBox())!;
    // Clicked in place, so Playwright doesn't scroll it first.
    await trigger.evaluate((el) => (el as HTMLElement).click());
    await page.waitForTimeout(1200);
    const after = (await trigger.boundingBox())!;
    expect(await page.evaluate(() => scrollY)).toBe(scrollBefore);
    // Scaled toward the top of the screen and moved down a little, not pulled up the page.
    expect(Math.abs(after.y - before.y)).toBeLessThan(40);
  });
});
