import { expect, test, type Page } from '@playwright/test';
import { swipe } from './gesture';
import { openDrawer, pointerFor, waitForRest } from './helpers';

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
