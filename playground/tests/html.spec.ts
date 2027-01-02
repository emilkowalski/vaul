import { expect } from '@playwright/test';
import { test } from '@vaul/conformance/harness';

test('HTML markup upgrades, preserves properties and dispatches cancelable requests', async ({ page }) => {
  // The standard playground constructs elements in JavaScript. An HTML consumer
  // can set attributes and properties before loading the custom element definitions.
  await page.route('**/plain.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">
      <link rel="stylesheet" href="/vaul.css"><link rel="stylesheet" href="/playground.css">
      <vaul-root id="sheet" snap-points="0.5, 0.92">
        <vaul-trigger>Open note</vaul-trigger>
        <vaul-portal>
          <vaul-overlay class="demo-overlay"></vaul-overlay>
          <vaul-content class="demo-content">
            <vaul-handle></vaul-handle>
            <vaul-title>Edit note</vaul-title>
            <vaul-description>Enter your text</vaul-description>
            <vaul-close>Done</vaul-close>
          </vaul-content>
        </vaul-portal>
      </vaul-root>
      <script>
        const sheet=document.getElementById('sheet');
        sheet.open=false;
        sheet.addEventListener('vaul-open-change',event=>event.preventDefault(),{once:true});
      </script>
      <script type="module" src="/web/index.js"></script>`,
    }),
  );
  await page.goto('/plain.html');
  const trigger = page.getByRole('button', { name: 'Open note' });
  const dialog = page.getByRole('dialog', { name: 'Edit note' });
  await trigger.click();
  await expect(dialog).toHaveCount(0);
  await trigger.click();
  await expect(dialog).toHaveCount(0);
  await page.evaluate(() => {
    const sheet = document.getElementById('sheet')!;
    sheet.addEventListener('vaul-open-change', (event) => {
      Reflect.set(sheet, 'open', (event as CustomEvent).detail.open);
    });
  });
  await trigger.click();
  await expect(dialog).toHaveAttribute('data-snap-point', '0.5');
  await expect(dialog).toHaveAccessibleDescription('Enter your text');
  const resize = page.getByRole('button', { name: 'Resize drawer' });
  await resize.click();
  await expect(dialog).toHaveAttribute('data-snap-point', '0.92');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await page.evaluate(() => document.getElementById('sheet')!.remove());
  await expect(page.locator('[data-vaul-no-elevate],[inert],[data-slot=drawer-viewport]')).toHaveCount(0);
});
