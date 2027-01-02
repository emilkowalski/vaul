import { expect, test } from '@playwright/test';
import { swipe, waitForRest } from '../../packages/conformance/src/gestures';
import { openDrawer } from './helpers';

test.describe('Scaled background', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/with-scaled-background');
  });

  test('scales and rounds the wrapper while open', async ({ page }) => {
    const wrapper = page.locator('[data-vaul-drawer-wrapper]');
    await openDrawer(page);
    const style = await wrapper.evaluate((el) => {
      const computed = getComputedStyle(el);
      return { transform: computed.transform, clip: computed.clipPath, origin: computed.transformOrigin };
    });
    const width = page.viewportSize()!.width;
    const scale = Number(style.transform.match(/matrix\(([^,]+)/)?.[1]);
    expect(scale).toBeCloseTo((width - 26) / width, 3);
    expect(style.clip).toContain('round 8px');
    expect(style.origin.startsWith(`${width / 2}px 0px`) || style.origin.endsWith('0px')).toBe(true);
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(0, 0, 0)');
  });

  test('a half-height flick carries through the first frame and keeps the background in sync', async ({ page }) => {
    await openDrawer(page);
    const content = page.getByTestId('content');
    const box = (await content.boundingBox())!;
    const samples = await content.evaluateHandle((node) => {
      const wrapper = document.querySelector('[data-vaul-drawer-wrapper]')!;
      const overlay = document.querySelector('[data-vaul-overlay]')!;
      const frames: { time: number; top: number; progress: number; opacity: number }[] = [];
      const observer = new MutationObserver(() => {
        if (!node.hasAttribute('data-closed')) return;
        observer.disconnect();
        const sample = (time: number) => {
          const rect = node.getBoundingClientRect();
          if (!rect.height || rect.top >= innerHeight) return;
          frames.push({
            time,
            top: rect.top,
            progress: Number(getComputedStyle(wrapper).getPropertyValue('--drawer-progress')),
            opacity: Number(getComputedStyle(overlay).opacity),
          });
          requestAnimationFrame(sample);
        };
        requestAnimationFrame(sample);
      });
      observer.observe(node, { attributes: true, attributeFilter: ['data-closed'] });
      return frames;
    });
    await swipe(page, content, { dy: box.height * 0.49, duration: 126, pointer: 'touch', at: { x: 40, y: 40 } });
    await expect(content).toBeHidden();
    const frames = await samples.jsonValue();
    expect(frames.length).toBeGreaterThanOrEqual(5);
    expect(frames[frames.length - 1]!.time - frames[0]!.time).toBeGreaterThan(90);
    expect(frames.filter((frame, i) => i && frame.top > frames[i - 1]!.top + 1).length).toBeGreaterThanOrEqual(4);
    for (const { progress, opacity } of frames) {
      expect(Math.abs(progress - opacity)).toBeLessThan(0.06);
    }
  });

  test('the wrapper can customize its corner radius', async ({ page }) => {
    const wrapper = page.locator('[data-vaul-drawer-wrapper]');
    await page.addStyleTag({ content: 'body { --vaul-background-color: rgb(20,30,40); }' });
    await wrapper.evaluate((el) => (el as HTMLElement).style.setProperty('--vaul-background-radius', '23px'));
    await openDrawer(page);
    await expect(wrapper).toHaveCSS('clip-path', /round 23px/);
    await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(20, 30, 40)');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('content')).toBeHidden();
    expect(await wrapper.evaluate((el) => (el as HTMLElement).style.getPropertyValue('--vaul-background-radius'))).toBe(
      '23px',
    );
  });

  test('interrupted opens restore the original wrapper and body styles', async ({ page }) => {
    await page.waitForLoadState('networkidle');
    const trigger = page.getByTestId('trigger');
    const wrapper = page.locator('[data-vaul-drawer-wrapper]');
    const before = await page.evaluate(() => document.body.style.background);
    for (let i = 0; i < 3; i++) {
      await trigger.dispatchEvent('click');
      await expect(page.getByTestId('content')).toBeVisible();
      await page.keyboard.press('Escape');
    }
    await expect(page.getByTestId('content')).toBeHidden();
    await expect.poll(() => wrapper.evaluate((el) => el.style.transform)).toBe('');
    await expect.poll(() => page.evaluate(() => document.body.style.background)).toBe(before);
  });

  test('cleans up after closing', async ({ page }) => {
    const wrapper = page.locator('[data-vaul-drawer-wrapper]');
    const bodyBackground = await page.locator('body').evaluate((el) => el.style.background);
    await openDrawer(page);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('content')).toBeHidden();
    await expect.poll(() => wrapper.evaluate((el) => getComputedStyle(el).transform)).toBe('none');
    await expect.poll(() => wrapper.evaluate((el) => el.getAttribute('style') ?? '')).toBe('');
    await expect.poll(() => page.locator('body').evaluate((el) => el.style.background)).toBe(bodyBackground);
  });

  test('on iOS the body’s color changes once more after it closes, so Safari looks at it again', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'webkit', 'For the status bar of iOS Safari');
    await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
    await page.reload();
    await openDrawer(page);
    const colors = await page.evaluateHandle(() => {
      const seen: [string, boolean][] = [];
      new MutationObserver(() => {
        const color = getComputedStyle(document.body).backgroundColor;
        if (color !== seen.at(-1)?.[0]) seen.push([color, !!document.querySelector('[data-vaul-overlay]')]);
      }).observe(document.body, { attributes: true, attributeFilter: ['style'] });
      return seen;
    });
    await page.keyboard.press('Escape');
    await expect.poll(() => colors.evaluate((seen) => seen.length)).toBe(3);
    const [own, nudge, last] = await colors.jsonValue();
    expect(nudge![1]).toBe(false);
    // One step from white.
    expect(nudge![0]).toMatch(/0\.996/);
    expect(last![0]).toBe(own![0]);
  });

  for (const direction of ['top', 'left', 'right'] as const) {
    test(`scales the wrapper for a ${direction} drawer`, async ({ page }) => {
      await page.getByRole('combobox', { name: 'Drawer direction' }).selectOption(direction);
      await openDrawer(page);
      await waitForRest(page.locator('[data-vaul-drawer]'));
      const transform = await page
        .locator('[data-vaul-drawer-wrapper]')
        .evaluate((el) => getComputedStyle(el).transform);
      expect(transform).not.toBe('none');
    });
  }
});

test.describe('Scaled background on a scrolled page', () => {
  test('the page on screen stays in place, scaled from the top of the screen', async ({ page }) => {
    await page.goto('/playground');
    const heading = page.getByRole('heading', { name: 'Scaled background', exact: true });
    const trigger = page.locator('div.rounded-xl').filter({ has: heading }).getByRole('button').last();
    await page.waitForLoadState('networkidle');
    await page.evaluate(() => document.fonts.ready);
    // WebKit's automation scroll skips descendants of offscreen content-visibility sections.
    await trigger.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    await page.waitForTimeout(300);
    const scrollBefore = await page.evaluate(() => scrollY);
    expect(scrollBefore).toBeGreaterThan(2000);
    const before = (await trigger.boundingBox())!;
    // Clicked in place, so Playwright doesn't scroll it first.
    await trigger.evaluate((el) => (el as HTMLElement).click());
    await page.waitForTimeout(1200);
    const after = (await trigger.boundingBox())!;
    expect(await page.evaluate(() => scrollY)).toBe(scrollBefore);
    // Scaled toward the top of the screen and moved down a little, not pulled up the page.
    expect(Math.abs(after.y - before.y)).toBeLessThan(40);
  });
});

test('the scaled page follows each nested drawer and returns one level at a time', async ({ page }) => {
  await page.goto('/playground?native&clean#nesting');
  await page.waitForLoadState('networkidle');
  const wrapper = page.locator('[data-vaul-drawer-wrapper]');
  const width = async () => (await wrapper.boundingBox())!.width;
  const initial = await width();
  const card = page.locator('#nesting div.rounded-xl').filter({ hasText: 'Scaled background + nested' }).last();
  await card.getByRole('button', { name: 'Open' }).click();
  const drawers = page.locator('[data-vaul-drawer][data-open]');
  await waitForRest(drawers.first());
  const parentWidth = await width();
  expect(parentWidth).toBeCloseTo(initial - 26, 0);
  for (let i = 0; i < 2; i++) {
    await page.getByRole('button', { name: 'Open child' }).click();
    const child = drawers.nth(1);
    await waitForRest(child);
    await expect.poll(width).toBeCloseTo(parentWidth - 16, 0);
    if (i === 1) {
      await page.getByRole('button', { name: 'Open grandchild' }).click();
      await waitForRest(drawers.nth(2));
      await expect.poll(width).toBeCloseTo(parentWidth - 32, 0);
      await page.keyboard.press('Escape');
      await expect(drawers).toHaveCount(2);
      // The closing drawer's outlet clears its variables once it has gone, so look after that too.
      await expect(page.locator('[data-vaul-drawer]:visible')).toHaveCount(2);
      await page.waitForTimeout(100);
      expect(await width()).toBeCloseTo(parentWidth - 16, 0);
    }
    if (i === 0 && (await child.getAttribute('data-driver')) === 'scroll-snap') {
      await child.evaluate((el) => {
        const host = el.parentElement!;
        host.dispatchEvent(new Event('touchstart'));
        host.style.scrollSnapType = 'none';
        host.scrollTop -= el.clientHeight / 2;
      });
      await expect.poll(width).toBeCloseTo(parentWidth - 8, 0);
      await child.evaluate((el) => {
        const host = el.parentElement!;
        host.dispatchEvent(new Event('touchmove'));
        host.dispatchEvent(new Event('touchend'));
        host.scrollTop = 0;
        host.dispatchEvent(new Event('scroll'));
        host.dispatchEvent(new Event('scrollend'));
      });
    } else await page.keyboard.press('Escape');
    await expect(drawers).toHaveCount(1);
    await expect.poll(width).toBeCloseTo(parentWidth, 0);
    await expect.poll(() => wrapper.evaluate((el) => el.style.scale)).toBe('');
    const clip = await wrapper.evaluate((el) => getComputedStyle(el).clipPath);
    expect(parseFloat(clip.split('round ')[1]!)).toBeCloseTo(8, 0);
  }
  await page.keyboard.press('Escape');
  await expect.poll(() => wrapper.evaluate((el) => el.style.transform)).toBe('');
  expect(await width()).toBeCloseTo(initial, 0);
});

test('a drag moves the page without animating its transform', async ({ page }, info) => {
  // Seeking a transform animation on every frame of a drag repainted the whole page in Chrome (#475).
  test.skip(!!info.project.use.hasTouch, 'Pointer driver');
  await page.goto('/with-scaled-background');
  await openDrawer(page);
  const wrapper = page.locator('[data-vaul-drawer-wrapper]');
  const scaleOf = () =>
    wrapper.evaluate((el) => Number(getComputedStyle(el).transform.match(/matrix\(([^,]+)/)?.[1] ?? 1));
  const transformAnimations = () =>
    wrapper.evaluate(
      (el) =>
        el
          .getAnimations()
          .filter((a) => (a.effect as KeyframeEffect).getKeyframes().some((k) => k.transform || k.scale)).length,
    );
  const open = await scaleOf();
  const box = (await page.getByTestId('content').boundingBox())!;
  const x = box.x + box.width / 2;
  await page.mouse.move(x, box.y + 10);
  await page.mouse.down();
  for (let step = 1; step <= 10; step++) await page.mouse.move(x, box.y + 10 + step * 15);
  await expect.poll(scaleOf).toBeGreaterThan(open + 0.001);
  expect(await transformAnimations()).toBe(0);
  await page.mouse.up();
});

test('iOS reuses the page across native drawers without attaching accelerated scroll transforms', async ({
  page,
}, info) => {
  test.skip(!info.project.name.startsWith('iphone'));
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
  await page.goto('/playground?native&clean#layout');
  await page.waitForLoadState('networkidle');
  const wrapper = page.locator('[data-vaul-drawer-wrapper]');
  const initial = (await wrapper.boundingBox())!.width;
  for (const title of ['Scaled background', 'Scaled, without black', 'Scaled background']) {
    const card = page
      .locator('#layout .rounded-xl')
      .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    await card.getByRole('button', { name: 'Open' }).tap();
    const drawer = page.locator('[data-vaul-drawer][data-open]').last();
    await waitForRest(drawer);
    await expect.poll(async () => (await wrapper.boundingBox())!.width).toBeCloseTo(initial - 26, 0);
    const accelerated = await wrapper.evaluate((el) =>
      el
        .getAnimations()
        .some(
          (a) =>
            a.timeline &&
            'source' in a.timeline &&
            (a.effect as KeyframeEffect).getKeyframes().some((k) => k.transform || k.scale),
        ),
    );
    expect(accelerated).toBe(false);
    await page.keyboard.press('Escape');
    await expect.poll(() => wrapper.evaluate((el) => el.style.transform)).toBe('');
  }
});

test('a child at a partial snap point preserves the parent page scale', async ({ page }, info) => {
  test.skip(!info.project.name.startsWith('iphone'));
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
  await page.goto('/nested-drawers?native&scaled&snaps');
  await openDrawer(page);
  const wrapper = page.locator('[data-vaul-drawer-wrapper]');
  const width = async () => (await wrapper.boundingBox())!.width;
  const before = await width();
  expect(before).toBeCloseTo(page.viewportSize()!.width, 0);
  await page.getByTestId('nested-trigger').dispatchEvent('click');
  const child = page.getByTestId('nested-content');
  await waitForRest(child);
  expect(await width()).toBeCloseTo(before, 0);
  await page.getByTestId('nested-close').dispatchEvent('click');
  await expect(child).toBeHidden();
  await expect.poll(width).toBeCloseTo(before, 0);
});

test('a scaled wrapper stays centered on resize and restores individual body styles', async ({ page }) => {
  await page.goto('/with-scaled-background');
  await page.evaluate(() => {
    document.body.style.setProperty('background-color', 'tomato', 'important');
    document.body.style.backgroundImage = 'linear-gradient(red, blue)';
  });
  await openDrawer(page);
  await page.setViewportSize({ width: 650, height: 500 });
  const wrapper = page.locator('[data-vaul-drawer-wrapper]');
  await expect(wrapper).toHaveCSS('transform-origin', '325px 0px');
  const box = (await wrapper.boundingBox())!;
  expect(Math.abs(box.x - (650 - box.x - box.width))).toBeLessThan(1);
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('content')).toBeHidden();
  await expect
    .poll(() =>
      page.evaluate(() => [
        document.body.style.backgroundColor,
        document.body.style.getPropertyPriority('background-color'),
        document.body.style.backgroundImage,
      ]),
    )
    .toEqual(['tomato', 'important', 'linear-gradient(red, blue)']);
});
