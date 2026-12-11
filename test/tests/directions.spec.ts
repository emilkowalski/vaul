import { expect, test } from '@playwright/test';
import { swipe } from './gesture';
import { pointerFor, waitForRest } from './helpers';

const directions = [
  { name: 'top', index: 0, swipe: { dy: -350 } },
  { name: 'right', index: 1, swipe: { dx: 250 } },
  { name: 'bottom', index: 2, swipe: { dy: 350 } },
  { name: 'left', index: 3, swipe: { dx: -250 } },
] as const;

test.describe('Directions', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/different-directions');
  });

  for (const direction of directions) {
    test.describe(direction.name, () => {
      test('rests against its edge', async ({ page }) => {
        await page.getByTestId('trigger').nth(direction.index).click();
        const content = page.locator(`[data-vaul-drawer-direction="${direction.name}"]`);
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
      });

      test('closes when swiped toward its edge', async ({ page }, testInfo) => {
        await page.getByTestId('trigger').nth(direction.index).click();
        const content = page.locator(`[data-vaul-drawer-direction="${direction.name}"]`);
        await expect(content).toBeVisible();
        await waitForRest(content);
        const box = (await content.boundingBox())!;
        // Press near the edge that leads the swipe, so the drag stays on screen.
        const at = {
          top: { x: box.width / 2, y: box.height - 40 },
          bottom: { x: box.width / 2, y: 200 },
          left: { x: box.width - 40, y: box.height / 2 },
          right: { x: 40, y: box.height / 2 },
        }[direction.name];
        await swipe(page, content, { ...direction.swipe, duration: 300, at, pointer: pointerFor(testInfo) });
        await expect(content).toBeHidden();
      });

      test('slides out when swiped closed, rather than vanishing', async ({ page }, testInfo) => {
        await page.getByTestId('trigger').nth(direction.index).click();
        const content = page.locator(`[data-vaul-drawer-direction="${direction.name}"]`);
        await expect(content).toBeVisible();
        await waitForRest(content);
        // How long it's on screen after the release, and whether it's still moving at the end.
        const trace = content.evaluate(
          (el) =>
            new Promise<number>((resolve) => {
              let released = 0;
              for (const type of ['pointerup', 'touchend'])
                addEventListener(type, () => (released ||= performance.now()), true);
              const check = () => {
                const gone = !el.isConnected || !el.checkVisibility();
                if (released && gone) resolve(performance.now() - released);
                else requestAnimationFrame(check);
              };
              check();
            }),
        );
        const box = (await content.boundingBox())!;
        const at = {
          top: { x: box.width / 2, y: box.height - 40 },
          bottom: { x: box.width / 2, y: 200 },
          left: { x: box.width - 40, y: box.height / 2 },
          right: { x: 40, y: box.height / 2 },
        }[direction.name];
        const pointer = pointerFor(testInfo);
        if (pointer === 'mouse') {
          // Trusted input: the bug depended on the browser's own event timestamps.
          const { dx = 0, dy = 0 } = direction.swipe as { dx?: number; dy?: number };
          await page.mouse.move(box.x + at.x, box.y + at.y);
          await page.mouse.down();
          for (let step = 1; step <= 12; step++) {
            await page.mouse.move(box.x + at.x + (dx * step) / 12, box.y + at.y + (dy * step) / 12);
            await page.waitForTimeout(16);
          }
          await page.mouse.up();
        } else {
          await swipe(page, content, { ...direction.swipe, duration: 300, at, pointer });
        }
        expect(await trace).toBeGreaterThan(120);
      });

      test('settles back when swiped away from its edge', async ({ page }, testInfo) => {
        await page.getByTestId('trigger').nth(direction.index).click();
        const content = page.locator(`[data-vaul-drawer-direction="${direction.name}"]`);
        await expect(content).toBeVisible();
        await waitForRest(content);
        const before = (await content.boundingBox())!;
        const away = { top: { dy: 60 }, bottom: { dy: -60 }, left: { dx: 60 }, right: { dx: -60 } }[direction.name];
        await swipe(page, content, { ...away, duration: 300, pointer: pointerFor(testInfo) });
        await waitForRest(content);
        const after = (await content.boundingBox())!;
        expect(Math.abs(after.x - before.x)).toBeLessThan(1);
        expect(Math.abs(after.y - before.y)).toBeLessThan(1);
      });
    });
  }
});
