import { test as base, expect, type Page } from '@playwright/test';
import { waitForRest } from './gestures.js';

export const frameworks = (process.env.VAUL_CONFORMANCE ?? '').split(',').filter(Boolean);
export const test = base.extend<{ errors: string[] }>({
  errors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text());
      });
      await use(errors);
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});
export async function go(page: Page, framework: string, example = 'basic') {
  await page.goto('/?framework=' + framework + '&example=' + example);
  const target = page.locator('#mount');
  await expect(target).toHaveAttribute('aria-busy', 'false');
  const error = await target.getAttribute('data-error');
  if (error) throw new Error('mount() failed. ' + error);
  await expect(page.getByTestId('trigger')).toHaveAttribute('data-state', 'closed');
}
export async function open(page: Page, prefix = '') {
  const panel = page.getByTestId(prefix + 'content');
  await page.getByTestId(prefix + 'trigger').click();
  await expect(panel).toBeVisible();
  await expect(panel).toHaveAttribute('data-state', 'open');
  await waitForRest(panel);
  return panel;
}
export async function closed(page: Page) {
  await expect(page.getByTestId('content')).toBeHidden();
  await expect(page.locator('[inert], [data-slot="drawer-viewport"]:visible')).toHaveCount(0);
  await expect(page.getByTestId('trigger')).toHaveAttribute('data-state', 'closed');
  await expect(page.getByTestId('trigger')).toBeFocused();
}
