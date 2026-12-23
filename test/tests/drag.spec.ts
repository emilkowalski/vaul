import { expect, test } from '@playwright/test';
import { pointerFor, swipe, waitForRest } from '../../packages/conformance/src/gestures';
import { openDrawer } from './helpers';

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

  test('progressively resists overdrag and springs back', async ({ page }, testInfo) => {
    const content = page.getByTestId('content');
    const first = await swipe(page, content, {
      dy: -100,
      duration: 250,
      at,
      pointer: pointerFor(testInfo),
      holdBeforeRelease: 80,
      measure: '[data-vaul-drawer]',
    });
    await waitForRest(content);
    const measured = await swipe(page, content, {
      dy: -300,
      duration: 400,
      at,
      pointer: pointerFor(testInfo),
      measure: '[data-vaul-drawer]',
    });
    expect(-first!.y).toBeGreaterThan(20);
    expect(-first!.y).toBeLessThan(30);
    expect(-measured!.y).toBeGreaterThan(-first!.y + 7);
    expect(-measured!.y).toBeLessThan(-first!.y * 2);
    expect(-measured!.y).toBeLessThan(48);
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

test('a late touch sample does not skip the visible part of the exit', async ({ page }) => {
  const content = page.getByTestId('content');
  const height = (await content.boundingBox())!.height;
  const samples = await content.evaluateHandle((node) => {
    const overlay = document.querySelector('[data-vaul-overlay]')!;
    const trace: { top: number; opacity: number }[] = [];
    // The phone loses time both handling the release and returning focus.
    node.addEventListener(
      'focusout',
      () => {
        const until = performance.now() + 16;
        while (performance.now() < until) {
          /* block one commit */
        }
        // A focus handler can queue work that runs after the close commit
        // but before the browser gets a chance to paint the release.
        queueMicrotask(() => {
          queueMicrotask(() => {
            const end = performance.now() + 55;
            while (performance.now() < end) {
              /* simulate a long task */
            }
          });
        });
      },
      { once: true },
    );
    for (const type of ['touchstart', 'touchmove', 'touchend']) {
      window.addEventListener(
        type,
        (event) => {
          Object.defineProperty(event, 'timeStamp', { value: event.timeStamp - 60 });
          if (type !== 'touchend') return;
          const until = performance.now() + 32;
          while (performance.now() < until) {
            /* before the close commit */
          }
          trace.push({ top: node.getBoundingClientRect().top, opacity: Number(getComputedStyle(overlay).opacity) });
          const frame = () => {
            if (!node.isConnected) return;
            trace.push({ top: node.getBoundingClientRect().top, opacity: Number(getComputedStyle(overlay).opacity) });
            if (trace.length < 10) requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        },
        true,
      );
    }
    return trace;
  });
  const start = (await content.boundingBox())!.y;
  await swipe(page, content, { dy: height * 0.3, duration: 65, pointer: 'touch', at: { x: 40, y: 150 } });
  await expect(content).toBeHidden();
  const frames = await samples.jsonValue();
  expect(frames.length).toBeGreaterThan(2);
  for (let index = 1; index < frames.length; index++) {
    const frame = frames[index]!;
    if (frame.top >= start + height) continue;
    expect(frame.top).toBeGreaterThanOrEqual(frames[index - 1]!.top - 1);
    expect(frame.opacity).toBeLessThanOrEqual(frames[index - 1]!.opacity + 0.01);
  }
  expect((frames[1]!.top - start) / height).toBeLessThan(0.5);
  expect(frames.some(({ top }) => top > start + height * 0.55 && top < start + height)).toBe(true);
});

test('a slow drag past halfway starts closing promptly from rest', async ({ page }) => {
  const content = page.getByTestId('content');
  const box = (await content.boundingBox())!;
  const samples = await content.evaluateHandle((node) => {
    const frames: { time: number; top: number }[] = [];
    window.addEventListener(
      'touchend',
      () => {
        const sample = (time: number) => {
          const rect = node.getBoundingClientRect();
          if (!rect.height || rect.top >= innerHeight) return;
          frames.push({ time, top: rect.top });
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      },
      { capture: true, once: true },
    );
    return frames;
  });
  await swipe(page, content, {
    dy: box.height * 0.58,
    duration: 450,
    holdBeforeRelease: 150,
    pointer: 'touch',
    at: { x: 40, y: 120 },
  });
  await expect(content).toBeHidden();
  const frames = await samples.jsonValue();
  const first = frames[0]!;
  const moving = frames.find((frame) => frame.time - first.time >= 45);
  expect(moving).toBeDefined();
  expect(moving!.top - first.top).toBeGreaterThan(box.height * 0.06);
});

test('spring acceleration on a tall drawer is not mistaken for a flick', async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 1366 });
  const content = page.getByTestId('content');
  await waitForRest(content);
  const height = (await content.boundingBox())!.height;
  const sample = await content.evaluateHandle((node) => {
    const result = { easing: '' };
    window.addEventListener(
      'touchend',
      () =>
        requestAnimationFrame(() => {
          const slide = node
            .getAnimations()
            .find((item) => (item.effect as KeyframeEffect).getKeyframes()[0]?.translate);
          result.easing = slide?.effect?.getTiming().easing ?? '';
        }),
      { capture: true, once: true },
    );
    return result;
  });
  await swipe(page, content, {
    dy: height * 0.58,
    duration: 450,
    holdBeforeRelease: 150,
    pointer: 'touch',
    at: { x: 40, y: 120 },
  });
  await expect(content).toBeHidden();
  expect((await sample.jsonValue()).easing).toBe('linear');
});
