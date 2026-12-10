import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { openDrawer, waitForRest } from './helpers';

/**
 * Plain bottom drawers on touch screens are moved by native scrolling. Drags need trusted touches,
 * which only Chromium's DevTools protocol can send; everything else runs on every touch device.
 */
test.beforeEach(({}, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, 'Native scrolling is for touch screens');
});

async function touchSwipe(
  page: Page,
  from: { x: number; y: number },
  dy: number,
  { ms = 200, release = true, client }: { ms?: number; release?: boolean; client?: CDPSession } = {},
) {
  const cdp = client ?? (await page.context().newCDPSession(page));
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: y === undefined ? [] : [{ x: Math.round(from.x), y: Math.round(y) }],
    });
  await send('touchStart', from.y);
  const steps = Math.max(4, Math.round(ms / 16));
  for (let step = 1; step <= steps; step++) {
    await send('touchMove', from.y + (dy * step) / steps);
    await page.waitForTimeout(16);
  }
  if (release) await send('touchEnd');
  return cdp;
}

test.describe('Native scrolling', () => {
  for (const path of ['/without-scaled-background', '/with-scaled-background', '/scrollable-page']) {
    test(`${path} opens where the pointer driver puts it, and closes`, async ({ page }) => {
      await page.goto(path);
      await openDrawer(page);
      const pointer = (await page.getByTestId('content').boundingBox())!;
      await expect(page.getByTestId('content')).toHaveAttribute('data-driver', 'pointer');

      await page.goto(`${path}?native`);
      await openDrawer(page);
      const content = page.getByTestId('content');
      test.skip((await content.getAttribute('data-driver')) === 'pointer', 'Not a plain bottom drawer');
      const native = (await content.boundingBox())!;
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(native[key] - pointer[key]), key).toBeLessThan(1);
      }
      await page.keyboard.press('Escape');
      await expect(content).toBeHidden();
    });
  }

  for (const name of ['inline', 'percent', 'calc', 'span', 'span-scroll', 'content-box', 'max-centered', 'm-auto']) {
    test(`a floating drawer (${name}) sits where the pointer driver puts it`, async ({ page }) => {
      const boxOf = async (query: string) => {
        await page.goto(`/compat-3${query}`);
        await openDrawer(page, `${name}-trigger`, `${name}-content`);
        return (await page.getByTestId(`${name}-content`).boundingBox())!;
      };
      const pointer = await boxOf('');
      const native = await boxOf('?native');
      await expect(page.getByTestId(`${name}-content`)).toHaveAttribute('data-driver', 'scroll-snap');
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(native[key] - pointer[key]), key).toBeLessThan(1.5);
      }
    });
  }

  test.describe('with a finger', () => {
    test.beforeEach(({ browserName }) => test.skip(browserName !== 'chromium', 'Needs trusted touches'));

    test('a swipe down closes it, and it slides out', async ({ page }) => {
      await page.goto('/with-scaled-background?native');
      await openDrawer(page);
      const content = page.getByTestId('content');
      await expect(content).toHaveAttribute('data-driver', 'scroll-snap');
      const box = (await content.boundingBox())!;
      await touchSwipe(page, { x: box.x + box.width / 2, y: box.y + 60 }, 300);
      await expect(content).toBeHidden();
    });

    test('follows the finger, and settles back from a short slow drag', async ({ page }) => {
      await page.goto('/with-scaled-background?native');
      await openDrawer(page);
      const content = page.getByTestId('content');
      const box = (await content.boundingBox())!;
      const start = { x: box.x + box.width / 2, y: box.y + 60 };
      const client = await touchSwipe(page, start, 80, { ms: 500, release: false });
      const held = (await content.boundingBox())!;
      // Less the few pixels the browser takes to recognize a scroll.
      expect(held.y - box.y).toBeGreaterThan(50);
      expect(held.y - box.y).toBeLessThan(90);
      await page.waitForTimeout(200);
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await waitForRest(content);
      expect(Math.abs((await content.boundingBox())!.y - box.y)).toBeLessThan(1.5);
    });

    test('the scaled background follows the finger', async ({ page }) => {
      await page.goto('/with-scaled-background?native');
      await openDrawer(page);
      const scale = () =>
        page
          .locator('[data-vaul-drawer-wrapper]')
          .evaluate((el) => Number(getComputedStyle(el).transform.match(/matrix\(([^,]+)/)?.[1]));
      const open = await scale();
      const box = (await page.getByTestId('content').boundingBox())!;
      await touchSwipe(page, { x: box.x + box.width / 2, y: box.y + 60 }, 200, { ms: 400, release: false });
      const dragged = await scale();
      expect(dragged).toBeGreaterThan(open);
      expect(dragged).toBeLessThan(1);
    });

    test('content scrolls with momentum, and only then moves the drawer', async ({ page }) => {
      await page.goto('/playground?native');
      await page.waitForLoadState('networkidle');
      const card = page.locator('div.rounded-xl').filter({ hasText: 'Long scrollable content' }).last();
      await card.getByRole('button', { name: 'Open' }).click();
      const content = page.locator('[data-vaul-drawer][data-open]');
      await waitForRest(content);
      const rest = (await content.boundingBox())!;
      const middle = { x: rest.x + rest.width / 2, y: rest.y + rest.height / 2 };
      const scrolled = () =>
        content.evaluate((el) =>
          Math.max(...[el, ...Array.from(el.querySelectorAll('*'))].map((node) => node.scrollTop)),
        );
      const client = await touchSwipe(page, middle, -250, { ms: 120 });
      await page.waitForTimeout(1000);
      const after = await scrolled();
      // Further than the finger went.
      expect(after).toBeGreaterThan(260);
      expect(Math.abs((await content.boundingBox())!.y - rest.y)).toBeLessThan(1.5);
      await touchSwipe(page, middle, 60, { ms: 500, client });
      await page.waitForTimeout(600);
      expect(await scrolled()).toBeLessThan(after);
      expect(Math.abs((await content.boundingBox())!.y - rest.y)).toBeLessThan(1.5);
    });

    test('data-vaul-no-drag areas do not drag the drawer', async ({ page }) => {
      await page.goto('/playground?native');
      await page.waitForLoadState('networkidle');
      const card = page.locator('div.rounded-xl').filter({ hasText: 'data-vaul-no-drag' }).last();
      await card.getByRole('button').last().click();
      const area = page.locator('[data-vaul-drawer] [data-vaul-no-drag]').first();
      await area.waitFor();
      const content = page.locator('[data-vaul-drawer][data-open]');
      await waitForRest(content);
      const rest = (await content.boundingBox())!;
      const box = (await area.boundingBox())!;
      await touchSwipe(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 200);
      await page.waitForTimeout(500);
      expect(Math.abs((await content.boundingBox())!.y - rest.y)).toBeLessThan(1.5);
    });
  });

  test.describe('drawers that need JavaScript keep it', () => {
    for (const path of ['/with-snap-points', '/with-modal-false']) {
      test(path, async ({ page }) => {
        await page.goto(`${path}?native`);
        await openDrawer(page);
        await expect(page.getByTestId('content')).toHaveAttribute('data-driver', 'pointer');
      });
    }
  });
});
