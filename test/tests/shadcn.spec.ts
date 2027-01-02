import { expect, test } from '@playwright/test';
import { pointerFor, swipe, waitForRest } from '../../packages/conformance/src/gestures';

// shadcn/ui's drawer.tsx, unchanged, positions content with `fixed` classes and fades the overlay
// with tailwindcss-animate. It has to keep working on v2.
const directions = [
  { name: 'bottom', swipe: { dy: 400 } },
  { name: 'top', swipe: { dy: -400 } },
  { name: 'left', swipe: { dx: -300 } },
  { name: 'right', swipe: { dx: 300 } },
] as const;

test.describe('shadcn/ui drawer', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/shadcn');
  });

  for (const direction of directions) {
    test.describe(direction.name, () => {
      test('opens against its edge with a dimmed page', async ({ page }) => {
        await page.getByTestId(`trigger-${direction.name}`).click();
        const content = page.getByTestId(`content-${direction.name}`);
        await expect(content).toBeVisible();
        await waitForRest(content);
        const box = (await content.boundingBox())!;
        const viewport = page.viewportSize()!;
        const gap = {
          top: box.y,
          bottom: viewport.height - (box.y + box.height),
          left: box.x,
          right: viewport.width - (box.x + box.width),
        }[direction.name];
        expect(Math.abs(gap)).toBeLessThan(1);
        const overlay = page.locator('[data-slot="drawer-overlay"]');
        await expect.poll(() => overlay.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.95);
      });

      test('its buttons work and Cancel closes it', async ({ page }) => {
        await page.getByTestId(`trigger-${direction.name}`).click();
        const content = page.getByTestId(`content-${direction.name}`);
        await waitForRest(content);
        await content.getByTestId('increase').click();
        await expect(content.getByTestId('goal')).toHaveText('360');
        await page.getByTestId(`close-${direction.name}`).click();
        await expect(content).toBeHidden();
      });

      test('closes when swiped toward its edge', async ({ page }, testInfo) => {
        await page.getByTestId(`trigger-${direction.name}`).click();
        const content = page.getByTestId(`content-${direction.name}`);
        await waitForRest(content);
        await swipe(page, content.locator('[data-slot="drawer-title"]'), {
          ...direction.swipe,
          duration: 250,
          pointer: pointerFor(testInfo),
        });
        await expect(content).toBeHidden();
      });
    });
  }
});
