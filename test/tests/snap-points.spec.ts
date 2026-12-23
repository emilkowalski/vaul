import { expect, test, type Page } from '@playwright/test';
import { pointerFor, swipe, waitForRest } from '../../packages/conformance/src/gestures';
import { trackDrawerSprings } from './helpers';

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
      clockOffset: 50,
      duration: 500,
      at,
      holdBeforeRelease: 150,
      pointer: pointerFor(testInfo),
    });
    await expect(page.getByTestId('active-snap-index')).toHaveText('1');
    await waitForRest(page.getByTestId('content'));
    expect(Math.abs((await visibleHeight(page)) - 355)).toBeLessThan(2);
  });

  test('a controlled swipe starts one spring toward the accepted point', async ({ page }, info) => {
    const content = page.getByTestId('content');
    const springs = await trackDrawerSprings(content);
    await swipe(page, content, { ...flick, at, pointer: pointerFor(info) });
    await waitForRest(content);
    await expect(page.getByTestId('active-snap-index')).toHaveText('2');
    expect(await springs.jsonValue()).toHaveLength(1);
  });

  test('a fast flick up skips past the middle snap point', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('content'), { ...flick, at, pointer: pointerFor(testInfo) });
    await expect(page.getByTestId('active-snap-index')).toHaveText('2');
  });

  for (const speed of [0.85, 2]) {
    test(`a ${speed} px/ms swipe from the highest stop ${speed === 2 ? 'dismisses' : 'keeps a lower stop'}`, async ({
      page,
    }, info) => {
      const content = page.getByTestId('content');
      const pointer = pointerFor(info);
      await swipe(page, content, { ...flick, at, pointer });
      await expect(page.getByTestId('active-snap-index')).toHaveText('2');
      await waitForRest(content);
      const dy = Math.round(page.viewportSize()!.height * 0.2);
      await swipe(page, content, { dy, duration: dy / speed, at, pointer });
      if (speed === 2) {
        await expect(content).toBeHidden();
        await expect(page.getByTestId('close-requests')).toHaveText('1');
      } else {
        await expect(page.getByTestId('active-snap-index')).toHaveText('1');
        await expect(page.getByTestId('close-requests')).toHaveText('0');
      }
    });
  }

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
    await expect(page.getByRole('dialog')).toHaveAccessibleName('The Hidden Details');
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
  test('the grip remains visible independently of its focus ring in forced colors', async ({ page }) => {
    await page.emulateMedia({ forcedColors: 'active' });
    test.skip(!(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)), 'Requires forced colors');
    await page.goto('/with-handle');
    const handle = page.getByRole('button', { name: 'Resize drawer' });
    await expect(handle).toHaveCSS('border-top-style', 'solid');
    await expect(handle).toHaveCSS('border-top-width', '2px');
    await expect(handle).toHaveCSS('height', '5px');
    await handle.focus();
    await expect(handle).toBeFocused();
    await expect(handle).not.toHaveCSS('outline-style', 'none');
  });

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

for (const mode of ['sequential', 'custom', 'locked']) {
  test(`a fast flick from full height respects ${mode} snap behavior`, async ({ page }, info) => {
    await page.goto('/with-snap-points?' + mode);
    await page.getByTestId('trigger').click();
    const content = page.getByTestId('content');
    const pointer = pointerFor(info);
    await waitForRest(content);
    for (const index of [1, 2]) {
      await swipe(page, content, { dy: -100, duration: 100, at, pointer });
      await expect(page.getByTestId('active-snap-index')).toHaveText(String(index));
      await waitForRest(content);
    }
    const dy = Math.round(page.viewportSize()!.height * 0.2);
    await swipe(page, content, { dy, duration: dy / 2, at, pointer });
    await waitForRest(content);
    await expect(content).toBeVisible();
    await expect(page.getByTestId('close-requests')).toHaveText('0');
    if (mode === 'sequential') await expect(page.getByTestId('active-snap-index')).toHaveText('1');
  });
}

test('unordered fractions dim only at the tallest point without changing the owner array', async ({ page }, info) => {
  await page.goto('/with-snap-points?unordered');
  await page.getByTestId('trigger').click();
  const content = page.getByTestId('content');
  await waitForRest(content);
  await swipe(page, content, { ...flick, at, pointer: pointerFor(info) });
  await waitForRest(content);
  await expect(page.getByTestId('active-snap-index')).toHaveText('1');
  await expect(page.locator('[data-vaul-overlay]')).toHaveAttribute('data-vaul-snap-points-overlay', 'true');
  await expect(content).toHaveAttribute('aria-modal', 'true');
});

test('non-dismissible drawers can return to the first point and expand again', async ({ page }, info) => {
  await page.goto('/with-snap-points?locked');
  await page.getByTestId('trigger').click();
  const content = page.getByTestId('content');
  await waitForRest(content);
  for (const [dy, index] of [
    [-200, 1],
    [180, 0],
    [180, 0],
    [-200, 1],
  ]) {
    await swipe(page, content, { dy, duration: 450, at, holdBeforeRelease: 150, pointer: pointerFor(info) });
    await waitForRest(content);
    await expect(page.getByTestId('active-snap-index')).toHaveText(String(index));
    await expect(content).toBeVisible();
    await expect(page.getByTestId('close-requests')).toHaveText('0');
  }
});

test('a CSS height cap offsets the top stop without shrinking lower points', async ({ page }, info) => {
  await page.goto('/with-snap-points?unordered');
  await page.addStyleTag({ content: '[data-vaul-drawer] {max-height:calc(100% - 50px)!important}' });
  await page.getByTestId('trigger').click();
  const content = page.getByTestId('content');
  await waitForRest(content);
  expect(Math.abs((await visibleHeight(page)) - page.viewportSize()!.height * 0.25)).toBeLessThan(2);
  await swipe(page, content, { ...flick, at, pointer: pointerFor(info) });
  await waitForRest(content);
  expect(Math.abs((await content.boundingBox())!.y - 50)).toBeLessThan(2);
});

test('the last row and footer are reachable at every snap point', async ({ page }) => {
  await page.goto('/playground?clean');
  await page.waitForLoadState('networkidle');
  const card = page
    .locator('div.rounded-xl')
    .filter({ has: page.getByRole('heading', { name: 'Scroll at every snap point' }) });
  await card.getByRole('button').last().click();
  const content = page.getByRole('dialog', { name: 'Saved places' });
  const list = content.getByRole('list');
  const done = content.getByRole('button', { name: 'Done' });
  for (const height of [240, 400, page.viewportSize()!.height * 0.95]) {
    await waitForRest(content);
    await list.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(content.getByText('Place 50', { exact: true })).toBeInViewport({ ratio: 0.98 });
    await expect(done).toBeInViewport({ ratio: 1 });
    expect(Math.abs(page.viewportSize()!.height - (await content.boundingBox())!.y - height)).toBeLessThan(2);
    if (height === 240 || height === 400) await content.getByRole('button', { name: 'Resize drawer' }).click();
  }
  await done.click();
  await expect(content).toBeHidden();
});

test('closing a controlled snap drawer never flashes back to its first stop', async ({ page }, info) => {
  await page.goto('/with-snap-points');
  await page.getByTestId('trigger').click();
  const content = page.getByTestId('content');
  await waitForRest(content);
  await swipe(page, content, { ...flick, at, pointer: pointerFor(info) });
  await waitForRest(content);
  await expect(page.getByTestId('active-snap-index')).toHaveText('2');
  const frames = await content.evaluateHandle((el) => {
    const samples: number[] = [];
    const frame = () => {
      if (!el.isConnected) return;
      if (el.getClientRects().length) samples.push(el.getBoundingClientRect().top);
      requestAnimationFrame(frame);
    };
    frame();
    return samples;
  });
  await page.keyboard.press('Escape');
  await expect(content).toBeHidden();
  await expect(page.getByTestId('active-snap-index')).toHaveText('0');
  const values = await frames.jsonValue();
  expect(values.length).toBeGreaterThan(2);
  expect(Math.max(...values.slice(1).map((y, i) => values[i] - y))).toBeLessThan(3);
});

test('a long sequential swipe crosses at most one stop even when the finger passes it', async ({ page }, info) => {
  await page.goto('/with-snap-points?sequential');
  await page.getByTestId('trigger').click();
  const content = page.getByTestId('content');
  await waitForRest(content);
  for (const [dy, index] of [
    [-480, 1],
    [-480, 2],
    [480, 1],
    [480, 0],
  ]) {
    await swipe(page, content, { dy, duration: 130, at, pointer: pointerFor(info) });
    await expect(page.getByTestId('active-snap-index')).toHaveText(String(index));
    await waitForRest(content);
    expect(await visibleHeight(page)).toBeCloseTo(
      index === 2 ? page.viewportSize()!.height * 0.97 : index === 1 ? 355 : 148,
      -1,
    );
  }
  await expect(page.getByTestId('close-requests')).toHaveText('0');
});

for (const mode of ['focus', 'refuse-focus']) {
  test(`Tab at a partial snap point keeps keyboard focus visible (${mode})`, async ({ page, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit does not tab to buttons by default');
    await page.goto('/with-snap-points?' + mode);
    await page.getByTestId('trigger').click();
    const content = page.getByTestId('content');
    await waitForRest(content);
    await page.getByTestId('resize-handle').focus();
    await page.keyboard.press('Tab');
    if (mode === 'refuse-focus') {
      await expect(content).toBeFocused();
      await expect(page.getByTestId('active-snap-index')).toHaveText('0');
      return;
    }
    await expect(page.getByTestId('active-snap-index')).toHaveText('2');
    await waitForRest(content);
    for (const [key, id] of [
      ['', 'offscreen'],
      ['Tab', 'close'],
      ['Shift+Tab', 'offscreen'],
    ]) {
      if (key) await page.keyboard.press(key);
      await expect(page.getByTestId(id)).toBeFocused();
      await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
    }
  });
}
