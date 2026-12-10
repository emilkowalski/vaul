import { expect, test, type Page } from '@playwright/test';
import { swipe } from './gesture';
import { pointerFor, waitForRest } from './helpers';

/** How much of the drawer is on screen, in px. */
async function visibleHeight(page: Page) {
  const box = (await page.getByTestId('content').boundingBox())!;
  return page.viewportSize()!.height - box.y;
}

const at = { x: 40, y: 60 };

/**
 * A flick strong enough to be projected past the middle snap point on any screen. UI SDK
 * projects a release like iOS (distance + velocity × 99), so on a tall iPad the same flick
 * that skips a point on a phone rightly stops at it.
 */
const flick = { dy: -320, duration: 48 };

// The page's 355px snap point doesn't fit under the full-height one on a landscape phone.
test.skip(({ viewport }) => (viewport?.height ?? 0) < 500, 'Snap points need a taller viewport');

test.describe('Snap points', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/with-snap-points');
    await page.getByTestId('trigger').click();
    await expect(page.getByTestId('content')).toBeVisible();
    await waitForRest(page.getByTestId('content'));
  });

  test('opens at the first snap point', async ({ page }) => {
    await expect(page.getByTestId('active-snap-index')).toHaveText('0');
    expect(Math.abs((await visibleHeight(page)) - 148)).toBeLessThan(2);
    await expect(page.getByTestId('content')).toHaveAttribute('data-vaul-snap-points', 'true');
  });

  test('moves to the next snap point after a slow drag up', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('content'), {
      dy: -200,
      duration: 500,
      at,
      holdBeforeRelease: 150,
      pointer: pointerFor(testInfo),
    });
    await expect(page.getByTestId('active-snap-index')).toHaveText('1');
    await waitForRest(page.getByTestId('content'));
    expect(Math.abs((await visibleHeight(page)) - 355)).toBeLessThan(2);
  });

  test('a fast flick up skips past the middle snap point', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('content'), { ...flick, at, pointer: pointerFor(testInfo) });
    await expect(page.getByTestId('active-snap-index')).toHaveText('2');
  });

  test('closes when dragged down from the first snap point', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('content'), { dy: 140, duration: 200, at, pointer: pointerFor(testInfo) });
    await expect(page.getByTestId('content')).toBeHidden();
  });

  test('steps back down one snap point at a time', async ({ page }, testInfo) => {
    const content = page.getByTestId('content');
    await swipe(page, content, { dy: -200, duration: 500, at, holdBeforeRelease: 150, pointer: pointerFor(testInfo) });
    await expect(page.getByTestId('active-snap-index')).toHaveText('1');
    await waitForRest(content);
    await swipe(page, content, { dy: 180, duration: 500, at, holdBeforeRelease: 150, pointer: pointerFor(testInfo) });
    await expect(page.getByTestId('active-snap-index')).toHaveText('0');
    await expect(content).toBeVisible();
  });

  test('only dims the page at the last snap point (fadeFromIndex)', async ({ page }) => {
    const overlay = page.locator('[data-vaul-overlay]');
    // Below the last snap point the page stays usable, like v1's fadeFromIndex.
    await expect.poll(() => overlay.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(0.05);
    await expect(page.getByTestId('content')).not.toHaveAttribute('aria-modal', 'true');
    // v1's attribute says whether the overlay is dimming.
    await expect(overlay).toHaveAttribute('data-vaul-snap-points-overlay', 'false');
  });
});

test.describe('Snap points, dimmed at the last one', () => {
  test('dims fully at the last snap point', async ({ page }, testInfo) => {
    await page.goto('/with-snap-points');
    await page.getByTestId('trigger').click();
    const content = page.getByTestId('content');
    await waitForRest(content);
    await swipe(page, content, { ...flick, at, pointer: pointerFor(testInfo) });
    await expect(page.getByTestId('active-snap-index')).toHaveText('2');
    await waitForRest(content);
    const overlay = page.locator('[data-vaul-overlay]');
    await expect.poll(() => overlay.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeGreaterThan(0.95);
    await expect(overlay).toHaveAttribute('data-vaul-snap-points-overlay', 'true');
  });
});

test.describe('Initial snap point', () => {
  test('opens at the controlled snap point', async ({ page }) => {
    await page.goto('/initial-snap');
    await waitForRest(page.getByTestId('content'));
    await expect(page.getByTestId('active-snap-index')).toHaveText('1');
    expect(Math.abs((await visibleHeight(page)) - 148)).toBeLessThan(2);
  });
});

test.describe('Handle', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/with-handle');
    await waitForRest(page.getByTestId('content'));
  });

  test('is a labelled button when there are snap points', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Resize drawer' })).toBeVisible();
  });

  test('keeps its pill look as a button under a CSS reset', async ({ page }) => {
    // The test app loads Tailwind's preflight, which makes every <button> transparent.
    const style = await page.getByTestId('handle').evaluate((handle) => {
      const computed = getComputedStyle(handle);
      return { background: computed.backgroundColor, height: computed.height, radius: computed.borderRadius };
    });
    expect(style).toEqual({ background: 'rgb(226, 226, 228)', height: '5px', radius: '16px' });
  });

  test('cycles through the snap points when pressed, without closing', async ({ page }) => {
    const handle = page.getByTestId('handle');
    await expect(page.getByTestId('active-snap-index')).toHaveText('0');
    await handle.click();
    await expect(page.getByTestId('active-snap-index')).toHaveText('1');
    await waitForRest(page.getByTestId('content'));
    await handle.click();
    await expect(page.getByTestId('active-snap-index')).toHaveText('0');
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('drags the drawer between snap points', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('handle'), {
      dy: -200,
      duration: 500,
      holdBeforeRelease: 150,
      pointer: pointerFor(testInfo),
    });
    await expect(page.getByTestId('active-snap-index')).toHaveText('1');
  });
});

test.describe('Handle keyboard', () => {
  test('moves between snap points with the arrow keys', async ({ page }) => {
    await page.goto('/with-handle');
    await waitForRest(page.getByTestId('content'));
    await page.getByTestId('handle').focus();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByTestId('active-snap-index')).toHaveText('1');
    await page.keyboard.press('ArrowDown');
    await expect(page.getByTestId('active-snap-index')).toHaveText('0');
  });
});
