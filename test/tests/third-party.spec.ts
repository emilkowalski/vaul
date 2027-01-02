import { expect, test } from '@playwright/test';
import { openDrawer } from './helpers';

// Radix renders these layers into document.body, outside the drawer. A modal drawer lives in
// the top layer and makes the rest of the page inert, so Vaul lifts them above it.
test.describe('Third-party layers inside a drawer', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/third-party');
    await openDrawer(page);
  });

  test('a sibling popover opened by Close survives drawer dismissal', async ({ page }) => {
    await page.getByRole('button', { name: 'Continue in popover' }).click();
    await expect(page.getByTestId('content')).toBeHidden();
    const next = page.getByRole('dialog', { name: 'Next step' });
    await expect(next).toBeVisible();
    await next.getByRole('button', { name: 'Finish' }).click();
    await expect(next).toBeHidden();
  });

  test('a Radix Select opens above the drawer and picks an option', async ({ page }) => {
    await page.getByTestId('select-trigger').click();
    await expect(page.getByTestId('option-cherry')).toBeVisible();
    await page.getByTestId('option-cherry').click();
    await expect(page.getByTestId('fruit-value')).toHaveText('cherry');
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('a Radix Popover is clickable, and pressing it does not close the drawer', async ({ page }) => {
    await page.getByTestId('popover-trigger').click();
    await page.getByTestId('popover-button').click();
    await page.getByTestId('popover-button').click();
    await expect(page.getByTestId('popover-button')).toHaveText('Clicked 2');
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('a Radix AlertDialog opens above the drawer', async ({ page }) => {
    await page.getByTestId('alert-trigger').click();
    await expect(page.getByTestId('alert-content')).toBeVisible();
    // The alert, not the drawer, gets the press at its center.
    const box = (await page.getByTestId('alert-content').boundingBox())!;
    const hit = await page.evaluate(
      ([x, y]) => !!document.elementFromPoint(x, y)?.closest('[data-testid="alert-content"]'),
      [box.x + box.width / 2, box.y + box.height / 2],
    );
    expect(hit).toBe(true);
    await page.getByTestId('alert-cancel').click();
    await expect(page.getByTestId('alert-content')).toBeHidden();
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('Escape closes the AlertDialog first, then the drawer', async ({ page }) => {
    await page.getByTestId('alert-trigger').click();
    await expect(page.getByTestId('alert-content')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('alert-content')).toBeHidden();
    await expect(page.getByTestId('content')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('content')).toBeHidden();
  });

  test('Escape closes an open Select without closing the drawer', async ({ page }) => {
    await page.getByTestId('select-trigger').click();
    await expect(page.getByTestId('option-apple')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('option-apple')).toBeHidden();
    await expect(page.getByTestId('content')).toBeVisible();
  });
});
