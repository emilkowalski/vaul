import { expect, test, type Page } from '@playwright/test';
import { pointerFor, swipe, waitForRest } from '../../packages/conformance/src/gestures';
import { openDrawer } from './helpers';

const log = (page: Page) => page.getByTestId('log').locator('li').allTextContents();

test.describe('Callbacks', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/callbacks');
    await openDrawer(page);
  });

  test('reports opening, then the end of the open animation', async ({ page }) => {
    await expect.poll(() => log(page)).toEqual(['openChange:true:trigger-press', 'animationEnd:true']);
  });

  test('reports an Escape close with its reason, onClose, then the end of the animation', async ({ page }) => {
    await page.keyboard.press('Escape');
    await expect
      .poll(() => log(page))
      .toEqual([
        'openChange:true:trigger-press',
        'animationEnd:true',
        'openChange:false:escape-key',
        'close',
        'animationEnd:false',
      ]);
  });

  test('reports a swipe close through onRelease and onDrag', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('body'), { dy: 450, duration: 400, pointer: pointerFor(testInfo) });
    await expect(page.getByTestId('content')).toBeHidden();
    // Reported once the drawer has decided, a frame after the release.
    await expect.poll(() => log(page)).toContain('release:false');
    const entries = await log(page);
    expect(entries).toContain('close');
    expect(entries.find((entry) => entry.startsWith('openChange:false'))).toBeTruthy();
    // onDrag reports how far the drawer has moved toward closing, from 0 to 1.
    const lastDrag = Number(await page.getByTestId('last-drag').textContent());
    expect(lastDrag).toBeGreaterThan(0.3);
    expect(lastDrag).toBeLessThanOrEqual(1);
  });

  test('reports a drag that settles back as a release that stays open', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('body'), {
      dy: 60,
      duration: 400,
      holdBeforeRelease: 150,
      pointer: pointerFor(testInfo),
    });
    await waitForRest(page.getByTestId('content'));
    await expect.poll(() => log(page)).toContain('release:true');
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('does not start a drag from an input', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('input'), { dy: 450, duration: 400, pointer: pointerFor(testInfo) });
    await page.waitForTimeout(500);
    await expect(page.getByTestId('content')).toBeVisible();
    await expect(page.getByTestId('last-drag')).toHaveText('none');
  });

  test('does not start a drag inside data-vaul-no-drag', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('no-drag'), { dy: 450, duration: 400, pointer: pointerFor(testInfo) });
    await page.waitForTimeout(500);
    await expect(page.getByTestId('content')).toBeVisible();
    await expect(page.getByTestId('last-drag')).toHaveText('none');
  });

  test('an explicit false no-drag attribute permits a swipe', async ({ page }, info) => {
    const area = page.getByTestId('no-drag');
    await area.evaluate((el) => el.setAttribute('data-vaul-no-drag', 'false'));
    const height = (await page.getByTestId('content').boundingBox())!.height;
    await swipe(page, area, { dy: height * 0.8, duration: 350, pointer: pointerFor(info) });
    await expect(page.getByTestId('content')).toBeHidden();
  });

  test('one outside press sends a single close request', async ({ page }) => {
    await page.mouse.click(10, 10);
    await expect(page.getByTestId('content')).toBeHidden();
    const entries = await log(page);
    expect(entries.filter((entry) => entry.startsWith('openChange:false'))).toHaveLength(1);
    expect(entries.filter((entry) => entry === 'close')).toHaveLength(1);
  });

  test('still drags from the body after a press inside data-vaul-no-drag', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('no-drag'), { dy: 100, duration: 200, pointer: pointerFor(testInfo) });
    await page.waitForTimeout(300);
    await swipe(page, page.getByTestId('body'), { dy: 450, duration: 400, pointer: pointerFor(testInfo) });
    await expect(page.getByTestId('content')).toBeHidden();
  });
});

test.describe('handleOnly', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/callbacks?handleOnly=true');
    await openDrawer(page);
  });

  test('ignores drags outside the handle', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('body'), { dy: 450, duration: 400, pointer: pointerFor(testInfo) });
    await page.waitForTimeout(500);
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('drags from the handle', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('handle'), { dy: 450, duration: 400, pointer: pointerFor(testInfo) });
    await expect(page.getByTestId('content')).toBeHidden();
  });

  test('drags from the handle again after an ignored drag', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('body'), { dy: 200, duration: 300, pointer: pointerFor(testInfo) });
    await page.waitForTimeout(300);
    await swipe(page, page.getByTestId('handle'), { dy: 450, duration: 400, pointer: pointerFor(testInfo) });
    await expect(page.getByTestId('content')).toBeHidden();
  });
});

test('the drag readout matches the last painted position when held still', async ({ page }, info) => {
  await page.goto('/playground?clean');
  await page.waitForLoadState('networkidle');
  const card = page
    .locator('div.rounded-xl')
    .filter({ has: page.getByRole('heading', { name: 'Drag tracking and release' }) });
  await card.getByRole('button').last().click();
  const content = page.locator('[data-vaul-drawer][data-open]').last();
  await waitForRest(content);
  const samples = await content.evaluateHandle((node) => {
    const values: number[] = [];
    const readout = node.querySelector('.tabular-nums')!;
    new MutationObserver(() => {
      if (!node.hasAttribute('data-dragging')) return;
      const progress = parseFloat((node as HTMLElement).style.getPropertyValue('--drawer-progress'));
      if (Number.isFinite(progress))
        queueMicrotask(() => values.push(Math.round(100 * (1 - progress)) - parseInt(readout.textContent!)));
    }).observe(node, { attributes: true, attributeFilter: ['style'] });
    return values;
  });
  await swipe(page, content, { dy: 65, duration: 260, holdBeforeRelease: 150, pointer: pointerFor(info) });
  const values = await samples.jsonValue();
  expect(values.length).toBeGreaterThan(2);
  expect(values.at(-1)).toBe(0);
  await waitForRest(content);
  await expect(content.locator('.tabular-nums')).toHaveText('0%');
});

for (const mode of ['refuse', 'cancel']) {
  test(`${mode} a close request without firing onClose`, async ({ page }) => {
    await page.goto(`/callbacks?${mode}=true`);
    const content = page.getByTestId('content');
    if (mode === 'cancel') await openDrawer(page);
    else await waitForRest(content);
    await page.keyboard.press('Escape');
    await expect.poll(() => log(page)).toContain('openChange:false:escape-key');
    await expect(content).toHaveAttribute('data-open', '');
    expect(await log(page)).not.toContain('close');
  });
}

test('the owner can start a close without a close request', async ({ page }) => {
  await page.goto('/callbacks?owner');
  await openDrawer(page);
  await page.getByTestId('owner-close').click();
  await expect(page.getByTestId('content')).toBeHidden();
  await expect
    .poll(() => log(page))
    .toEqual(['openChange:true:trigger-press', 'animationEnd:true', 'close', 'animationEnd:false']);
});

test('a resize preserves new sizing and overflow styles supplied by React', async ({ page }) => {
  await page.goto('/callbacks?size');
  await openDrawer(page);
  await page.getByTestId('resize').click();
  const content = page.getByTestId('content');
  await expect(content).toHaveCSS('max-height', '280px');
  const { width, height } = page.viewportSize()!;
  await page.setViewportSize({ width: width - 20, height });
  await waitForRest(content);
  await expect(content).toHaveCSS('max-height', '280px');
  await expect(content).toHaveCSS('min-height', '60px');
  await expect(content).toHaveCSS('overflow-y', 'auto');
});
