import { expect, test } from '@playwright/test';
import { swipe } from './gesture';
import { openDrawer, pointerFor, translateOf, waitForRest } from './helpers';

test.describe('Scrollable content', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/scrollable-with-inputs');
    await openDrawer(page);
  });

  test('scrolls with the wheel instead of moving the drawer', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Wheel input on desktop projects');
    const scroller = page.getByTestId('scroller');
    await scroller.hover();
    await page.mouse.wheel(0, 400);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(100);
    expect(await translateOf(page.getByTestId('content'))).toBe(0);
  });

  test('does not drag the drawer down while its content is scrolled', async ({ page }, testInfo) => {
    const scroller = page.getByTestId('scroller');
    await scroller.evaluate((el) => (el.scrollTop = 400));
    const measured = await swipe(page, scroller, {
      dy: 200,
      duration: 300,
      pointer: pointerFor(testInfo),
      holdBeforeRelease: 50,
      measure: '[data-vaul-drawer]',
    });
    expect(measured!.y).toBe(0);
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('drags the drawer once its content is scrolled to the top', async ({ page }, testInfo) => {
    const content = page.getByTestId('content');
    const height = (await content.boundingBox())!.height;
    await swipe(page, page.getByTestId('scroller'), {
      dy: height * 0.7,
      duration: 400,
      pointer: pointerFor(testInfo),
      at: { x: 20, y: 120 },
    });
    await expect(content).toBeHidden();
  });

  test('typing in an input keeps the drawer in place', async ({ page }) => {
    const input = page.getByPlaceholder('Input').first();
    await input.click();
    await input.fill('Hello');
    await expect(input).toHaveValue('Hello');
    await waitForRest(page.getByTestId('content'));
    await expect(page.getByTestId('content')).toBeVisible();
  });
});
