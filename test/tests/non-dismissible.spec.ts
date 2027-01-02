import { expect, test } from '@playwright/test';
import { pointerFor, swipe, waitForRest } from '../../packages/conformance/src/gestures';
import { openDrawer } from './helpers';

test.describe('Non-dismissible', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/non-dismissible');
    await openDrawer(page);
  });

  test('stays open on Escape', async ({ page }) => {
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('stays open on an outside press', async ({ page }) => {
    await page.mouse.click(10, 10);
    await page.waitForTimeout(400);
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('stays open after a swipe down', async ({ page }, testInfo) => {
    await swipe(page, page.getByTestId('content'), {
      dy: 400,
      duration: 300,
      at: { x: 40, y: 200 },
      pointer: pointerFor(testInfo),
    });
    await page.waitForTimeout(600);
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('closes from its own button', async ({ page }) => {
    await page.getByTestId('dismiss-button').click();
    await expect(page.getByTestId('content')).toBeHidden();
  });
});

test('a touch directly on button text activates once', async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch);
  await page.goto('/non-dismissible');
  await openDrawer(page);
  const button = page.getByTestId('dismiss-button');
  const clicks = await button.evaluateHandle((el) => {
    const log: boolean[] = [];
    el.addEventListener('click', (e) => log.push(e.isTrusted));
    return log;
  });
  const point = await button.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const r = range.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  });
  await page.touchscreen.tap(point.x, point.y);
  await expect(page.getByTestId('content')).toBeHidden();
  expect(await clicks.jsonValue()).toEqual([true]);
});

test('a refused swipe asks once for confirmation on a touch screen', async ({ page }, info) => {
  test.skip(!info.project.use.hasTouch);
  await page.goto('/playground?native&clean#layers');
  await page.waitForLoadState('networkidle');
  const card = page.locator('#layers .rounded-xl').filter({ hasText: 'Confirm before closing' }).last();
  await card.getByRole('button', { name: 'Open' }).tap();
  const content = page.locator('[data-vaul-drawer][data-open]').last();
  await expect(content).toHaveAttribute('data-driver', 'pointer');
  await waitForRest(content);
  await swipe(page, content, { dy: 110, duration: 150, at: { x: 150, y: 14 }, pointer: 'touch' });
  await expect(page.getByRole('alertdialog')).toHaveCount(1);
  await page.getByRole('button', { name: 'Keep editing' }).tap();
  await expect(content).toBeVisible();
  await expect(page.getByRole('alertdialog')).toHaveCount(0);
});
