import { test as base, expect, type Page } from '@playwright/test';
import { waitForRest } from '../../test/tests/helpers';

export const frameworks = ['react', 'vue', 'svelte', 'solid', 'angular', 'web'];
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
  await expect(page.locator('#mount')).toHaveAttribute('aria-busy', 'false');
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
