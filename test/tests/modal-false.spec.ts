import { expect, test } from '@playwright/test';
import { openDrawer } from './helpers';

test.describe('modal={false}', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/with-modal-false');
    await openDrawer(page);
  });

  test('leaves the page behind interactive', async ({ page }) => {
    await page.getByTestId('behind').click();
    await expect(page.getByTestId('behind')).toHaveText('Behind 1');
  });

  test('is not announced as a modal dialog', async ({ page }) => {
    await expect(page.getByTestId('content')).not.toHaveAttribute('aria-modal', 'true');
    await expect(page.getByRole('button', { name: 'Behind 0' })).toBeVisible();
  });
});
