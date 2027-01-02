import { expect, test } from '@playwright/test';
import { pointerFor, swipe, waitForRest } from '../../packages/conformance/src/gestures';
import { openDrawer, translateOf } from './helpers';

test('the page accepts a wheel scroll before the drawer finishes exiting', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Wheel input on desktop projects');
  await page.goto('/scrollable-page');
  await openDrawer(page);
  const content = page.getByTestId('content');
  const start = await page.evaluate(() => window.scrollY);
  await page.mouse.move(100, 120);
  await page.keyboard.press('Escape');
  await content.evaluate(() => new Promise(requestAnimationFrame));
  await page.mouse.wheel(0, -180);
  await expect.poll(() => page.evaluate(() => window.scrollY), { intervals: [16] }).toBeLessThan(start);
  await expect(content).toBeVisible();
});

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
    const scroller = page.getByTestId('scroller');
    await scroller.evaluate((el) => (el.scrollTop = 400));
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
    await scroller.evaluate((el) => (el.scrollTop = 0));
    await swipe(page, scroller, {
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

  test('a real touch scrolls the content, not the drawer, until it reaches the top', async ({
    page,
    browserName,
  }, testInfo) => {
    test.skip(!testInfo.project.use.hasTouch || browserName !== 'chromium', 'Real touch input needs CDP');
    const content = page.getByTestId('content');
    const scroller = page.getByTestId('scroller');
    const box = (await scroller.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const x = box.x + 20;
    const drag = async (fromY: number, toY: number) => {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: fromY, id: 1 }] });
      for (let step = 1; step <= 15; step++) {
        const y = fromY + ((toY - fromY) * step) / 15;
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y, id: 1 }] });
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    };

    // Swipe up: the text scrolls and the drawer stays where it is.
    await drag(box.y + box.height - 40, box.y + 60);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(50);
    await waitForRest(content);
    expect(await translateOf(content)).toBe(0);

    // Swipe down while scrolled: the text scrolls back and the drawer stays open.
    const scrolled = await scroller.evaluate((el) => el.scrollTop);
    await drag(box.y + 60, box.y + 160);
    await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeLessThan(scrolled);
    await waitForRest(content);
    await expect(content).toBeVisible();
  });
});

test('an absolute drawer swipes closed after scrolling to the trigger and preserves the page position', async ({
  page,
}, info) => {
  await page.goto('/scrollable-page');
  await page.addStyleTag({ content: '[data-vaul-drawer] {position:absolute;}' });
  await page.waitForLoadState('networkidle');
  const trigger = page.getByTestId('trigger');
  await trigger.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const start = await page.evaluate(() => scrollY);
  expect(start).toBeGreaterThan(0);
  await openDrawer(page);
  const content = page.getByTestId('content');
  const height = (await content.boundingBox())!.height;
  await swipe(page, content, { dy: height * 0.8, duration: 380, at: { x: 30, y: 55 }, pointer: pointerFor(info) });
  await expect(content).toBeHidden();
  expect(await page.evaluate(() => scrollY)).toBe(start);
});

test('the overscroll filler does not cover content below the fold', async ({ page }) => {
  await page.goto('/scrollable-with-inputs');
  await page.addStyleTag({
    content:
      '[data-vaul-drawer] { overflow-y:auto; height:50vh; } [data-testid=scroller] { flex:none; overflow:visible; background:rgb(200,40,50); }',
  });
  await openDrawer(page);
  const content = page.getByTestId('content');
  await content.evaluate((el) => (el.scrollTop = 90));
  const bounds = (await content.boundingBox())!;
  const clip = {
    x: Math.floor(bounds.x + bounds.width / 2),
    y: Math.floor(bounds.y + bounds.height - 72),
    width: 12,
    height: 12,
  };
  const before = await page.screenshot({ clip });
  await page.addStyleTag({ content: '[data-vaul-drawer]::after {visibility:hidden!important}' });
  expect((await page.screenshot({ clip })).equals(before)).toBe(true);
});

test('following a Next link from a modal releases scroll on the destination', async ({
  page,
  browserName,
  isMobile,
}) => {
  await page.goto('/with-redirect');
  await openDrawer(page);
  await page.getByTestId('link').click();
  await page.waitForURL('**/with-redirect/long-page');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.scrollingElement!).overflowY))
    .not.toBe('hidden');
  // Desktop WebKit can deliver a wheel event to the new page while its
  // scrolling tree still has the old overflow lock. Let the unlock paint.
  if (browserName === 'webkit' && !isMobile) {
    await page.evaluate(async () => {
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
    });
  }
  if (browserName === 'webkit' && isMobile) await page.evaluate(() => window.scrollBy(0, innerHeight));
  else await page.mouse.wheel(0, page.viewportSize()!.height);
  await expect(page.getByText('content only visible after scroll')).toBeInViewport();
});

test('closing a partial non-modal drawer keeps the page where the user scrolled', async ({ page }, info) => {
  await page.goto('/with-modal-false');
  await page.addStyleTag({ content: 'body { min-height:300vh }' });
  await openDrawer(page);
  await page.evaluate(() => scrollTo(0, innerHeight));
  const start = await page.evaluate(() => scrollY);
  expect(start).toBeGreaterThan(0);
  await swipe(page, page.getByTestId('content'), {
    dy: 155,
    duration: 150,
    at: { x: 40, y: 40 },
    pointer: pointerFor(info),
  });
  await expect(page.getByTestId('content')).toBeHidden();
  expect(await page.evaluate(() => scrollY)).toBe(start);
});
