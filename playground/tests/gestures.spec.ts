import { expect } from '@playwright/test';
import { swipe } from '../../test/tests/gesture';
import { pointerFor, waitForRest } from '../../test/tests/helpers';
import { touchSwipe } from '../../test/tests/touch';
import { closed, frameworks, go, open, test } from './helpers';

const at = { x: 32, y: 30 };
for (const framework of frameworks)
  test.describe(framework, () => {
    test('only a press on the grip can drag a handle-only drawer', async ({ page }, info) => {
      await go(page, framework, 'handle');
      const panel = await open(page);
      const flick = { pointer: pointerFor(info), dy: 180, duration: 110 } as const;
      await swipe(page, panel, { ...flick, at });
      await waitForRest(panel);
      await expect(panel).toHaveAttribute('data-state', 'open');
      await swipe(page, page.getByTestId('handle'), flick);
      await closed(page);
    });

    test('sequential swipes advance exactly one stop', async ({ page }, info) => {
      await go(page, framework, 'sequential');
      const panel = await open(page);
      for (const [dy, point] of [
        [-170, '0.55'],
        [-170, '0.92'],
        [170, '0.55'],
        [170, '0.28'],
      ] as const) {
        await swipe(page, panel, { pointer: pointerFor(info), dy, at, duration: 80 });
        await expect(panel).toHaveAttribute('data-snap-point', point);
        await waitForRest(panel);
      }
      await swipe(page, panel, { pointer: pointerFor(info), dy: 150, at, duration: 90 });
      await closed(page);
    });

    for (const edge of ['left', 'right', 'top'])
      test(edge + ' drawer opens flush with the edge and dismisses', async ({ page, isMobile }) => {
        await go(page, framework, edge);
        const panel = await open(page);
        await expect(page.locator('#events')).toContainText('Opening finished');
        const rect = (await panel.boundingBox())!;
        const gap =
          edge === 'top' ? rect.y : edge === 'left' ? rect.x : page.viewportSize()!.width - rect.width - rect.x;
        expect(Math.abs(gap)).toBeLessThan(2);
        if (isMobile) {
          await page.getByTestId('close').tap();
        } else {
          const dx = edge === 'left' ? -320 : edge === 'right' ? 320 : 0;
          await swipe(page, panel, {
            at: { x: rect.width / 2, y: 36 },
            dx,
            dy: edge === 'top' ? -180 : 0,
            duration: 150,
          });
        }
        await closed(page);
      });

    test('outside press closes and restores focus', async ({ page, isMobile }) => {
      await go(page, framework);
      await open(page);
      if (isMobile) await page.touchscreen.tap(60, 70);
      else await page.mouse.click(60, 70);
      await closed(page);
      await expect(page.locator('#events')).toContainText('Close · outside-press');
    });

    test('keyboard reaches the scrollable list and the last input', async ({ page }) => {
      await go(page, framework, 'keyboard');
      const panel = await open(page);
      const input = panel.getByRole('textbox');
      await page.getByTestId('scroller').focus();
      await page.keyboard.press('End');
      await expect.poll(() => page.getByTestId('scroller').evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
      await input.focus();
      await expect(input).toBeInViewport();
      await input.fill('Lisbon');
      await page.keyboard.press('Escape');
      await closed(page);
    });
  });

for (const framework of frameworks)
  test.describe(framework + ' native input', () => {
    test.beforeEach(({ browserName, isMobile }) => {
      test.skip(isMobile && browserName !== 'chromium', 'Trusted mobile swipes use Chromium CDP');
    });

    test('short pull returns to rest and a flick reports a single release and closes', async ({ page, isMobile }) => {
      await go(page, framework, 'callbacks');
      const panel = await open(page);
      const box = (await panel.boundingBox())!;
      const from = { x: box.x + at.x, y: box.y + at.y };
      if (isMobile) {
        const client = await touchSwipe(page, from, 38, { ms: 390, release: false });
        await page.waitForTimeout(210);
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await page.mouse.move(from.x, from.y);
        await page.mouse.down();
        await page.mouse.move(from.x, from.y + 38, { steps: 10 });
        await page.waitForTimeout(210);
        await page.mouse.up();
      }
      const events = page.locator('#events li');
      await expect(events.filter({ hasText: 'Released · open' })).toHaveCount(1);
      await waitForRest(panel);
      expect(Math.abs((await panel.boundingBox())!.y - box.y)).toBeLessThan(2);
      if (isMobile) await touchSwipe(page, from, box.height - 45, { ms: 130 });
      else await swipe(page, panel, { at, dy: box.height - 45, duration: 130 });
      await closed(page);
      await expect(events.filter({ hasText: 'Released · closed' })).toHaveCount(1);
      await expect(events.filter({ hasText: 'Drag started' })).toHaveCount(2);
    });

    test('swipe refused by owner settles back without a close callback', async ({ page, isMobile }) => {
      await go(page, framework, 'refused');
      const panel = await open(page);
      const box = (await panel.boundingBox())!;
      if (isMobile) await touchSwipe(page, { x: 40, y: box.y + 30 }, box.height - 48, { ms: 140 });
      else await swipe(page, panel, { at, dy: box.height - 48, duration: 140 });
      await expect(page.locator('#events')).toContainText('Refused · swipe');
      await waitForRest(panel);
      expect(Math.abs((await panel.boundingBox())!.y - box.y)).toBeLessThan(2);
      await expect(page.locator('#events')).not.toContainText('Closed');
      await page.getByTestId('close').click();
      await closed(page);
    });

    test('controlled swipes move to the middle stop and keep it', async ({ page, isMobile }) => {
      await go(page, framework, 'controlled');
      const panel = await open(page);
      const start = (await panel.boundingBox())!;
      const dy = -Math.round(page.viewportSize()!.height * 0.27);
      if (isMobile) {
        const client = await touchSwipe(page, { x: 40, y: start.y + 42 }, dy, { ms: 465, release: false });
        await page.waitForTimeout(210);
        await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      } else {
        await swipe(page, panel, { at, dy, duration: 465, holdBeforeRelease: 210 });
      }
      await expect(panel).toHaveAttribute('data-snap-point', '0.55');
      await waitForRest(panel);
      expect(Math.abs((await panel.boundingBox())!.y - start.y - dy)).toBeLessThan(3);
      await expect(page.locator('#events')).toContainText('Snap 0.55 · swipe');
    });

    test('text selection area never initiates a drag', async ({ page, isMobile }) => {
      await go(page, framework, 'selection');
      const panel = await open(page);
      const before = (await panel.boundingBox())!;
      const area = page.getByTestId('no-drag');
      const rect = (await area.boundingBox())!;
      if (isMobile) await touchSwipe(page, { x: rect.x + 20, y: rect.y + 10 }, 100, { ms: 90 });
      else await swipe(page, area, { dy: 200, duration: 110 });
      await waitForRest(panel);
      await expect(panel).toHaveAttribute('data-state', 'open');
      expect(Math.abs((await panel.boundingBox())!.y - before.y)).toBeLessThan(2);
    });

    test('scroll within the list without dragging the drawer or page', async ({ page, isMobile }) => {
      await go(page, framework, 'scroll');
      const panel = await open(page);
      const list = page.getByTestId('scroller');
      const before = (await panel.boundingBox())!;
      const rect = (await list.boundingBox())!;
      const from = { x: rect.x + 100, y: rect.y + rect.height - 45 };
      if (isMobile) await touchSwipe(page, from, -190, { ms: 230 });
      else {
        await page.mouse.move(from.x, from.y);
        await page.mouse.wheel(0, 240);
      }
      await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(80);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      expect(Math.abs((await panel.boundingBox())!.y - before.y)).toBeLessThan(2);
    });
  });
