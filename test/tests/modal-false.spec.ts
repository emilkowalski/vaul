import { expect, test } from '@playwright/test';
import { waitForRest } from '../../packages/conformance/src/gestures';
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

test.describe('modal={false} on an iPhone', () => {
  test.beforeEach(async ({ page }, { project }) => {
    test.skip(!project.use.hasTouch, 'Native scrolling is for touch screens');
    await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'iPhone' }));
    await page.goto('/native-shapes?native');
    await page.waitForLoadState('networkidle');
  });

  test('scrolls natively, keeps its gap and lets taps through to the page', async ({ page }) => {
    await page.getByRole('button', { name: 'Notice', exact: true }).click();
    const toast = page.locator('[data-vaul-drawer]');
    await expect(toast).toBeVisible();
    await waitForRest(toast);
    await expect(toast).toHaveAttribute('data-driver', 'scroll-snap');
    expect(Math.abs((await toast.boundingBox())!.y - 12)).toBeLessThan(1);
    const under = (x: number, y: number) =>
      page.evaluate(
        ([x, y]) => {
          const el = document.elementFromPoint(x!, y!);
          if (el?.closest('[data-vaul-drawer]')) return 'drawer';
          return el?.closest('[data-slot="drawer-viewport"]') ? 'viewport' : 'page';
        },
        [x, y],
      );
    const { width, height } = page.viewportSize()!;
    expect(await under(width / 2, 40)).toBe('drawer');
    expect(await under(width / 2, height - 40)).toBe('page');
    await page.touchscreen.tap(4, height - 4);
    await expect(toast).toHaveAttribute('data-state', 'open');
  });

  // Only Safari on a phone has this, and it's how the page is kept usable around a drawer there.
  test('clips the drawer’s viewport to it and its shadow', async ({ page }) => {
    await page.addInitScript(() => {
      const supports = CSS.supports.bind(CSS);
      CSS.supports = (...args: [string, string?]) =>
        args[0].includes('-webkit-touch-callout') || (supports as (...args: unknown[]) => boolean)(...args);
    });
    await page.reload();
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name: 'Notice', exact: true }).click();
    const toast = page.locator('[data-vaul-drawer]');
    await expect(toast).toBeVisible();
    await waitForRest(toast);
    const clipped = await toast.evaluate((el) => {
      const host = el.closest<HTMLElement>('[data-slot="drawer-viewport"]')!;
      const box = el.getBoundingClientRect();
      const middle = box.top + box.height / 2;
      const over = (x: number, y: number) => {
        const hit = document.elementFromPoint(x, y);
        return hit?.closest('[data-vaul-drawer]') ? 'drawer' : host.contains(hit) ? 'viewport' : 'page';
      };
      const look = () => ({
        drawer: over(innerWidth / 2, middle),
        // It reaches 22px down.
        shadow: over(innerWidth / 2, box.bottom + 18),
        below: over(innerWidth / 2, box.bottom + 65),
        beside: box.left > 40 ? [over(4, middle), over(innerWidth - 4, middle)] : ['page', 'page'],
      });
      const rest = look();
      // As it springs back.
      host.dataset.vaulHeld = 'free';
      const settling = look();
      host.dataset.vaulHeld = '';
      const held = getComputedStyle(host).clipPath;
      delete host.dataset.vaulHeld;
      return { rest, settling, held };
    });
    const usable = { drawer: 'drawer', shadow: 'viewport', below: 'page', beside: ['page', 'page'] };
    expect(clipped.rest).toEqual(usable);
    expect(clipped.settling).toEqual(usable);
    expect(clipped.held).toBe('none');
  });
});
