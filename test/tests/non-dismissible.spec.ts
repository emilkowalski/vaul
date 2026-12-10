import { expect, test } from '@playwright/test';
import { swipe } from './gesture';
import { openDrawer, pointerFor } from './helpers';

test.describe('Non-dismissible', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/non-dismissible');
    await openDrawer(page);
  });

  test('stays open on Escape', async ({ page }) => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('stays open on an outside press', async ({ page }) => {
    await page.mouse.click(10, 10);
    await page.waitForTimeout(400);
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('stays open after a swipe down', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('content'), {
      dy: 400,
      duration: 300,
      at: { x: 40, y: 200 },
      pointer: pointerFor(testInfo),
    });
    await page.waitForTimeout(600);
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('closes from its own button', async ({ page }) => {
    await page.getByTestId('dismiss-button').click();
    await expect(page.getByTestId('content')).toBeHidden();
  });
});
