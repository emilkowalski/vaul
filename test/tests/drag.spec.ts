import { expect, test } from '@playwright/test';
import { swipe } from './gesture';
import { openDrawer, pointerFor, waitForRest } from './helpers';

test.beforeEach(async ({ page }) => {
  await page.goto('/without-scaled-background');
  await openDrawer(page);
});

// Presses land on the drawer's body, clear of its buttons and links.
const at = { x: 40, y: 300 };

test.describe('Dragging', () => {
  test('follows the pointer', async ({ page }, testInfo) => {
    const measured = await swipe(page, page.getByTestId('content'), {
      dy: 200,
      duration: 400,
      at,
      pointer: pointerFor(testInfo),
      holdBeforeRelease: 120,
      measure: '[data-vaul-drawer]',
    });
    // Within the 4–8px slop before a drag starts.
    expect(measured!.y).toBeGreaterThan(190);
    expect(measured!.y).toBeLessThanOrEqual(200);
  });

  // A release closes the drawer when it would coast past half its height, as on iOS:
  // where it's let go, plus velocity × 99. Gestures are sized to the drawer, which is
  // about 470px tall on an iPhone SE and 1100px on an iPad.
  test('closes after a long drag down', async ({ page }, testInfo) => {
    const height = (await page.getByTestId('content').boundingBox())!.height;
    await swipe(page, page.getByTestId('content'), {
      dy: height * 0.7,
      duration: 500,
      at,
      pointer: pointerFor(testInfo),
    });
    await expect(page.getByTestId('content')).toBeHidden();
  });

  test('settles back after a short, slow drag down', async ({ page }, testInfo) => {
    const content = page.getByTestId('content');
    await swipe(page, content, { dy: 80, duration: 500, at, pointer: pointerFor(testInfo), holdBeforeRelease: 150 });
    await waitForRest(content);
    await expect(content).toBeVisible();
    await expect(content).toHaveCSS('translate', /^0px$|^0px 0px$/);
  });

  test('closes after a short, fast flick down', async ({ page }, testInfo) => {
    const height = (await page.getByTestId('content').boundingBox())!.height;
    await swipe(page, page.getByTestId('content'), {
      dy: height * 0.2,
      duration: 44,
      at,
      pointer: pointerFor(testInfo),
    });
    await expect(page.getByTestId('content')).toBeHidden();
  });

  test('stretches less than 24px when pulled past the top, then springs back', async ({ page }, testInfo) => {
    const content = page.getByTestId('content');
    const measured = await swipe(page, content, {
      dy: -300,
      duration: 400,
      at,
      pointer: pointerFor(testInfo),
      measure: '[data-vaul-drawer]',
    });
    expect(measured!.y).toBeLessThan(0);
    expect(measured!.y).toBeGreaterThan(-24);
    await waitForRest(content);
    await expect(content).toHaveCSS('translate', /^0px$|^0px 0px$/);
  });

  test('fades the overlay with the drag', async ({ page }, testInfo) => {
    const content = page.getByTestId('content');
    const height = (await content.boundingBox())!.height;
    // Hold the drawer at about half its height, and read the overlay while it's held.
    const gesture = swipe(page, content, {
      dy: height / 2,
      duration: 250,
      at,
      pointer: pointerFor(testInfo),
      holdBeforeRelease: 700,
    });
    await page.waitForTimeout(550);
    const opacity = Number(await page.getByTestId('overlay').evaluate((el) => getComputedStyle(el).opacity));
    await gesture;
    expect(opacity).toBeGreaterThan(0.2);
    expect(opacity).toBeLessThan(0.8);
  });

  test('a press on a button inside it is a click, not a drag', async ({ page }) => {
    await page.getByTestId('controlled-close').click();
    await expect(page.getByTestId('content')).toBeHidden();
  });
});

test.describe('Dragging with real input', () => {
  test('a trusted mouse drag closes it', async ({ page }, testInfo) => {
    test.skip(!!testInfo.project.use.hasTouch, 'Mouse input on desktop projects');
    await waitForRest(page.getByTestId('content'));
    const box = (await page.getByTestId('content').boundingBox())!;
    // Higher than `at`, below the close buttons, so the drag clears half the drawer even after the
    // drag slop.
    await page.mouse.move(box.x + at.x, box.y + 160);
    await page.mouse.down();
    // Stay inside the viewport: Playwright's Firefox reports bogus coordinates outside it.
    const end = page.viewportSize()!.height - 10;
    await page.mouse.move(box.x + at.x, end, { steps: 20 });
    await page.mouse.up();
    await expect(page.getByTestId('content')).toBeHidden();
  });

  test('a trusted touch drag closes it', async ({ page, browserName }, testInfo) => {
    test.skip(!testInfo.project.use.hasTouch || browserName !== 'chromium', 'Real touch input needs CDP');
    const box = (await page.getByTestId('content').boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const point = (y: number) => [{ x: box.x + at.x, y: box.y + at.y + y, id: 1 }];
    await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: point(0) });
    for (let step = 1; step <= 20; step++) {
      await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: point(step * 25) });
    }
    await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(page.getByTestId('content')).toBeHidden();
  });
});
