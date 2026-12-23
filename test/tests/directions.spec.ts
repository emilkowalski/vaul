import { expect, test } from '@playwright/test';
import { pointerFor, swipe, waitForRest } from '../../packages/conformance/src/gestures';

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

      test('a release timestamp ahead of the clock still moves the drawer offscreen', async ({ page }) => {
        await page.getByTestId('trigger').nth(direction.index).click();
        const content = page.getByTestId('content');
        await waitForRest(content);
        const horizontal = direction.name === 'left' || direction.name === 'right';
        const sign = direction.name === 'top' || direction.name === 'left' ? -1 : 1;
        const samples = await content.evaluateHandle(
          (node, { horizontal, sign }) => {
            const frames: number[] = [];
            const overlay = document.querySelector('[data-vaul-overlay]')!;
            const opacity: number[] = [];
            // iOS can paint a frozen layer even as the DOM reports motion
            // when the release is paused across the first frame.
            const paused: boolean[] = [];
            const release: { easing?: string; samples?: number } = {};
            const sample = () => {
              if (!node.isConnected || !node.getClientRects().length) return;
              // Exercise a missed frame during the top drawer's release. The
              // first paint must still see a playing spring after a slow commit.
              if (!frames.length && !horizontal && sign < 0) {
                const until = performance.now() + 32;
                while (performance.now() < until) {
                  /* simulate synchronous work in a touchend listener */
                }
              }
              const box = node.getBoundingClientRect();
              const remaining = horizontal
                ? sign < 0
                  ? box.right
                  : innerWidth - box.left
                : sign < 0
                ? box.bottom
                : innerHeight - box.top;
              if (frames.length === 1) {
                const slide = node
                  .getAnimations()
                  .find((a) => (a.effect as KeyframeEffect)?.getKeyframes()[0]?.translate !== undefined);
                paused.push(slide?.playState === 'paused');
                // The spring is already sampled into the translate frames.
                // A second easing here breaks momentum after finger-up.
                if (slide?.effect) {
                  release.easing = slide.effect.getTiming().easing;
                  release.samples = (slide.effect as KeyframeEffect).getKeyframes().length;
                }
              }
              frames.push(remaining);
              opacity.push(Number(getComputedStyle(overlay).opacity));
              if (remaining > 0 && frames.length < 45) requestAnimationFrame(sample);
            };
            window.addEventListener('touchend', sample, { capture: true, once: true });
            return { frames, opacity, paused, release };
          },
          { horizontal, sign },
        );
        const box = (await content.boundingBox())!;
        const distance = Math.min(115, (horizontal ? box.width : box.height) * 0.35);
        await swipe(page, content, {
          dx: horizontal ? sign * distance : 0,
          dy: horizontal ? 0 : sign * distance,
          at: { x: box.width / 2, y: box.height / 2 },
          duration: 80,
          clockOffset: 50,
          pointer: 'touch',
        });
        await expect(content).toBeHidden({ timeout: 1100 });
        const { frames, opacity, paused, release } = await samples.jsonValue();
        expect(paused).toEqual([false]);
        if (direction.name !== 'bottom') {
          expect(release.samples).toBeGreaterThan(2);
          expect(release.easing).toBe('linear');
        }
        expect(frames.length).toBeGreaterThan(3);
        expect(frames[2]!).toBeLessThan(frames[0]! - 3);
        expect(frames.some((px) => px > 0 && px < frames[0]! * 0.65)).toBe(true);
        expect(frames.at(-1)!).toBeLessThanOrEqual(1);
        expect(opacity.at(-1)!).toBeLessThan(0.05);
        for (let i = 1; i < frames.length; i++) expect(frames[i]!).toBeLessThanOrEqual(frames[i - 1]! + 1);
      });

      test('settles back when swiped away from its edge', async ({ page }, testInfo) => {
        await page.getByTestId('trigger').nth(direction.index).click();
        const content = page.locator(`[data-vaul-drawer-direction="${direction.name}"]`);
        await expect(content).toBeVisible();
        await waitForRest(content);
        const before = (await content.boundingBox())!;
        const away = { top: { dy: 60 }, bottom: { dy: -60 }, left: { dx: 60 }, right: { dx: -60 } }[direction.name];
        await swipe(page, content, { ...away, duration: 300, clockOffset: 50, pointer: pointerFor(testInfo) });
        await waitForRest(content);
        const after = (await content.boundingBox())!;
        expect(Math.abs(after.x - before.x)).toBeLessThan(1);
        expect(Math.abs(after.y - before.y)).toBeLessThan(1);
      });
    });
  }
});

test('a side swipe restores the trigger and releases offscreen playground controls', async ({ page }, info) => {
  await page.goto('/playground?clean#directions');
  await page.waitForLoadState('networkidle');
  const card = page.locator('#directions div.rounded-xl').filter({ hasText: 'From the right' }).last();
  const trigger = card.getByRole('button', { name: 'Open' });
  await trigger.click();
  const drawer = page.locator('[data-vaul-drawer][data-open]').last();
  await waitForRest(drawer);
  await swipe(page, drawer, { dx: 210, duration: 160, at: { x: 40, y: 100 }, pointer: pointerFor(info) });
  await expect(drawer).toBeHidden();
  await expect(trigger).toBeFocused();
  await expect(page.locator('main section [inert]')).toHaveCount(0);
  await page
    .locator('#basics div.rounded-xl')
    .first()
    .getByRole('button', { name: 'Open', exact: true })
    .first()
    .click();
  await expect(page.getByRole('dialog', { name: 'Default drawer' })).toBeVisible();
});

for (const side of ['left', 'right'] as const) {
  test(`a native ${side} drawer keeps its side in a right-to-left page`, async ({ page }) => {
    await page.goto('/different-directions?native');
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => (document.documentElement.dir = 'rtl'));
    await page
      .getByTestId('trigger')
      .nth(directions.find(({ name }) => name === side)!.index)
      .click();
    const content = page.locator(`[data-vaul-drawer-direction="${side}"][data-open]`).last();
    await waitForRest(content);
    const box = (await content.boundingBox())!;
    const gap = side === 'left' ? box.x : page.viewportSize()!.width - (box.x + box.width);
    expect(Math.abs(gap)).toBeLessThan(1);
  });
}
