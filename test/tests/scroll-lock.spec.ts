import { test, expect } from '@playwright/test';
import { ANIMATION_DURATION } from './constants';
import { openDrawer } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/without-scaled-background');
});

test.describe('Scroll lock', () => {
  test('should release the body scroll lock after closing', async ({ page }) => {
    await openDrawer(page);
    await expect(page.locator('body')).toHaveAttribute('data-scroll-locked', '1');

    await page.getByTestId('drawer-close').click();
    await page.waitForTimeout(ANIMATION_DURATION + 200);

    await expect(page.locator('body')).not.toHaveAttribute('data-scroll-locked', '1');
    await expect(page.getByTestId('overlay')).toHaveCount(0);
  });

  test('should release the body scroll lock even if the overlay exit animation never ends', async ({ page }) => {
    await openDrawer(page);
    await expect(page.locator('body')).toHaveAttribute('data-scroll-locked', '1');

    // Simulate a missed `animationend` on the overlay (interrupted/overridden
    // animation): Radix keeps the overlay mounted waiting for it, and the
    // overlay is what holds the scroll lock.
    await page.addStyleTag({
      content: "[data-vaul-overlay][data-state='closed'] { animation-play-state: paused !important; }",
    });

    await page.getByTestId('drawer-close').click();
    await page.waitForTimeout(ANIMATION_DURATION + 200);

    await expect(page.locator('body')).not.toHaveAttribute('data-scroll-locked', '1');
    await expect(page.getByTestId('overlay')).toHaveCount(0);
  });
});
