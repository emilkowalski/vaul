import { touchSwipe, waitForRest } from '../../packages/conformance/src/gestures';
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { openDrawer, trackDrawerSprings } from './helpers';

/**
 * Plain bottom drawers on touch screens are moved by native scrolling. Drags need trusted touches,
 * which only Chromium's DevTools protocol can send; everything else runs on every touch device.
 */
test.beforeEach(({}, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch, 'Native scrolling is for touch screens');
});

test.describe('Native scrolling', () => {
  test('catching the opening spring keeps the sheet at the finger', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
    await page.goto('/with-scaled-background?native');
    await page.waitForLoadState('networkidle');
    const jump = await page.getByTestId('trigger').evaluate(async (trigger: HTMLElement) => {
      trigger.click();
      for (let frame = 0; frame < 20; frame++) {
        await new Promise(requestAnimationFrame);
        const el = document.querySelector<HTMLElement>('[data-vaul-drawer][data-driver="scroll-snap"]');
        const spring = el
          ?.getAnimations()
          .find((animation) =>
            (animation.effect as KeyframeEffect).getKeyframes().some((keyframe) => keyframe.translate),
          );
        if (!el || !spring || Number(spring.currentTime) < 16) continue;
        // Make the rendered position differ from the SDK's estimate based on elapsed time.
        spring.pause();
        spring.currentTime = 85;
        const before = el.getBoundingClientRect().top;
        const touch = (type: string, dy: number) => {
          const point = { identifier: 1, clientX: 120, clientY: before + dy, target: el };
          el.dispatchEvent(
            Object.assign(new Event(type, { bubbles: true }), { touches: [point], changedTouches: [point] }),
          );
        };
        touch('touchstart', 0);
        const distance = Math.abs(el.getBoundingClientRect().top - before);
        const follows = 'ScrollTimeline' in window && 'onscrollend' in el && CSS.supports('display', 'grid-lanes');
        touch('touchmove', 4);
        await new Promise(requestAnimationFrame);
        return { distance, state: spring.playState, moved: follows ? el.getBoundingClientRect().top - before : null };
      }
      throw new Error('Missing native entry');
    });
    expect(jump.state).toBe('idle');
    expect(jump.distance).toBeLessThan(2);
    if (jump.moved !== null) expect(Math.abs(jump.moved - 4)).toBeLessThan(2);
  });

  for (const [route, kept] of [
    ['with-scaled-background', false],
    ['with-snap-points', true],
  ] as const) {
    test(`${route}: ${
      kept ? 'animates' : 'leaves out'
    } the variables only a drawer with snap points has use for`, async ({ page }) => {
      await page.goto(`/${route}?native`);
      await page.waitForLoadState('networkidle');
      const look = () =>
        page.getByTestId('content').evaluate((el) => ({
          animated: el
            .getAnimations()
            .filter(({ timeline }) => timeline === document.timeline)
            .flatMap((a) => Object.keys((a.effect as KeyframeEffect).getKeyframes()[0] ?? {}))
            .filter((key) => /^--drawer-(progress|dim|expand)$/.test(key)).length,
          expand: getComputedStyle(el).getPropertyValue('--drawer-expand'),
        }));
      await page.getByTestId('trigger').click();
      await expect(page.getByTestId('content')).toBeVisible();
      expect((await look()).animated).toBe(kept ? 3 : 0);
      await waitForRest(page.getByTestId('content'));
      if (!kept) expect(Number((await look()).expand)).toBeGreaterThan(0.95);
    });
  }

  for (const route of ['with-scaled-background', 'with-snap-points']) {
    test(`${route}: Safari doesn't wait for the page to scroll the drawer`, async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'platform', { get: () => 'iPhone' });
        // What's listening for moves it can cancel, on the document.
        const blocking = new Set<unknown>();
        Object.assign(window, { blocking });
        const { addEventListener: add, removeEventListener: remove } = EventTarget.prototype;
        EventTarget.prototype.addEventListener = function (type, listener, options) {
          if (this === document && type === 'touchmove' && typeof options === 'object' && options.passive === false)
            blocking.add(listener);
          return add.call(this, type, listener, options);
        };
        EventTarget.prototype.removeEventListener = function (type, listener, options) {
          if (this === document && type === 'touchmove') blocking.delete(listener);
          return remove.call(this, type, listener, options);
        };
      });
      await page.goto(`/${route}?native`);
      await page.waitForLoadState('networkidle');
      const touch = (selector: string) =>
        page.locator(selector).evaluate((el) => {
          el.dispatchEvent(
            Object.assign(new Event('touchstart', { bubbles: true, composed: true }), {
              touches: [{ clientX: 1, clientY: 1 }],
            }),
          );
          const { size } = (window as unknown as { blocking: Set<unknown> }).blocking;
          el.dispatchEvent(Object.assign(new Event('touchend', { bubbles: true, composed: true }), { touches: [] }));
          return size;
        });
      const content = '[data-testid="content"]';
      for (let round = 0; round < 2; round++) {
        await page.getByTestId('trigger').click();
        await waitForRest(page.getByTestId('content'));
        if (await page.locator(`${content}[data-scroll-guard]`).count()) {
          expect(await touch(content)).toBe(0);
          expect(await touch('body')).toBe(1);
          expect(await touch(content)).toBe(0);
        } else expect(route).toBe('with-snap-points');
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('content')).toBeHidden();
        // Gone along with the drawer.
        expect(await touch('body')).toBe(0);
      }
    });
  }

  test('where the browser may stop follows each change of mind', async ({ page }) => {
    await page.goto('/with-scaled-background?native');
    await openDrawer(page);
    const tops = await page.locator('[data-slot="drawer-viewport"]').evaluate(async (host: HTMLElement) => {
      const tops: string[] = [];
      host.dataset.vaulAim = 'either';
      for (const at of ['90px', '410px', '200px']) {
        host.style.setProperty('--vaul-aim', at);
        host.style.setProperty('--vaul-aim-or', at);
        await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
        tops.push(getComputedStyle(host, '::before').top, getComputedStyle(host, '::after').top);
      }
      return tops;
    });
    expect(tops).toEqual(['90px', '90px', '410px', '410px', '200px', '200px']);
  });

  test('on iOS opening starts one spring, on the frame after the one it is ready in', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'platform', { value: 'iPhone' });
      const log = ((window as any).opening = { laidOut: 0, starts: [] as number[] });
      let running: Animation | null = null;
      const animate = Element.prototype.animate;
      Element.prototype.animate = function (keyframes, options) {
        const animation = animate.call(this, keyframes, options);
        if (this.hasAttribute('data-vaul-drawer') && (keyframes as PropertyIndexedKeyframes)?.translate)
          running = animation;
        return animation;
      };
      // UI SDK replaces the first spring right away. Safari shows it if it's made to lay out before that.
      const scrollTop = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')!;
      Object.defineProperty(Element.prototype, 'scrollTop', {
        ...scrollTop,
        get() {
          if (running?.playState === 'running' && this.dataset.slot === 'drawer-viewport') log.laidOut++;
          return scrollTop.get!.call(this);
        },
      });
      const startTime = Object.getOwnPropertyDescriptor(Animation.prototype, 'startTime')!;
      Object.defineProperty(Animation.prototype, 'startTime', {
        ...startTime,
        set(time) {
          const target = (this.effect as KeyframeEffect | null)?.target;
          if (this.playState === 'paused' && target?.closest('[data-slot^="drawer-"]')) {
            log.starts.push(time - Number(document.timeline.currentTime));
            running = null;
          }
          startTime.set!.call(this, time);
        },
      });
    });
    await page.goto('/with-scaled-background?native');
    await openDrawer(page);
    const { laidOut, starts } = await page.evaluate(() => (window as any).opening);
    expect(laidOut).toBe(0);
    // The drawer, its overlay and its variables, all on the same frame.
    expect(starts.length).toBeGreaterThan(1);
    for (const start of starts) expect(Math.abs(start - 16)).toBeLessThan(2);
  });

  for (const [first, wait, driver] of [
    ['opening', 120, 'scroll-snap'],
    ['closing', 20, 'scroll-snap'],
    ['closing', 120, 'scroll-snap'],
    ['opening', 120, 'pointer'],
    ['closing', 75, 'pointer'],
  ] as const) {
    test(`on iOS changing your mind ${wait}ms into ${first} turns it around where it is (${driver})`, async ({
      page,
    }) => {
      await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
      await page.goto('/with-scaled-background' + (driver === 'scroll-snap' ? '?native' : ''));
      await page.waitForLoadState('networkidle');
      if (first === 'closing') await openDrawer(page);
      const steps = await page.evaluate(
        async ({ first, wait, driver }) => {
          const frame = () => new Promise<number>(requestAnimationFrame);
          const toggle = () => document.querySelector<HTMLElement>('[data-testid="trigger"]')!.click();
          const close = () =>
            (document.activeElement ?? document.body).dispatchEvent(
              new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
            );
          const moving = () =>
            document
              .querySelector('[data-vaul-drawer]')
              ?.getAnimations()
              .find((animation) => (animation.effect as KeyframeEffect).getKeyframes()[0]?.translate);
          if (first === 'opening') toggle();
          else close();
          const before = performance.now();
          while (!moving() || performance.now() - before < wait) await frame();
          // What the two curves say at the same moment, and for as long as the screen still plays the first.
          const sheet = document.querySelector<HTMLElement>('[data-vaul-drawer]')!;
          if (sheet.dataset.driver !== driver) throw new Error('Unexpected drawer driver');
          const overlay = document.querySelector<HTMLElement>('[data-vaul-overlay]')!;
          const shown = () => ({
            time: performance.now(),
            top: sheet.getBoundingClientRect().top,
            dim: Number(getComputedStyle(overlay).opacity),
          });
          const from = shown();
          if (first === 'opening') close();
          else toggle();
          const samples = [from];
          for (let index = 0; index < 12; index++) {
            await frame();
            if (!sheet.isConnected) break;
            samples.push(shown());
          }
          const height = sheet.offsetHeight;
          return samples.slice(1).map((sample, index) => ({
            height,
            passed: sample.time - samples[index]!.time,
            top: sample.top - samples[index]!.top,
            dim: sample.dim - samples[index]!.dim,
          }));
        },
        { first, wait, driver },
      );
      expect(steps.length).toBeGreaterThan(4);
      for (const { height, passed, top, dim } of steps) {
        expect(Math.abs(top) / Math.max(passed, 16)).toBeLessThan(5.5);
        // In landscape a short drawer can cover a fifth of its height in one frame.
        if (driver === 'pointer' && first === 'closing') expect(Math.abs(dim + top / height)).toBeLessThan(0.09);
        else expect(Math.abs(dim) / Math.max(passed, 16)).toBeLessThan(0.011);
      }
    });
  }

  test('content that grows while it opens never sets it back', async ({ page }) => {
    await page.goto('/callbacks?native');
    await page.waitForLoadState('networkidle');
    const tops = await page.getByTestId('trigger').evaluate(async (trigger: HTMLElement) => {
      trigger.click();
      const tops: number[] = [];
      let grown = 0;
      for (let frame = 0; frame < 60; frame++) {
        await new Promise(requestAnimationFrame);
        const el = document.querySelector<HTMLElement>('[data-vaul-drawer][data-driver="scroll-snap"]');
        if (!el) continue;
        const { top } = el.getBoundingClientRect();
        tops.push(top);
        if (!grown && innerHeight - top > 60) grown = tops.push(NaN);
        if (grown && !el.style.paddingBottom) el.style.paddingBottom = '40px';
      }
      return tops;
    });
    const at = tops.findIndex(Number.isNaN);
    expect(at).toBeGreaterThan(0);
    const way = tops.filter((top) => !Number.isNaN(top));
    for (let index = 1; index < way.length; index++) expect(way[index]! - way[index - 1]!).toBeLessThan(2);
    // It did grow on its way, rather than at rest.
    expect(tops[at - 1]! - way[way.length - 1]!).toBeGreaterThan(60);
  });

  test('letting go of a caught opening springs on from where it was held', async ({ page }) => {
    await page.goto('/with-scaled-background?native');
    await page.waitForLoadState('networkidle');
    const held = await page.getByTestId('trigger').evaluate(async (trigger: HTMLElement) => {
      const frame = () => new Promise(requestAnimationFrame);
      trigger.click();
      let el: HTMLElement | null = null;
      const travelled = () => innerHeight - el!.getBoundingClientRect().top;
      for (let i = 0; i < 40; i++) {
        await frame();
        el = document.querySelector<HTMLElement>('[data-vaul-drawer][data-driver="scroll-snap"]');
        if (el && travelled() > 40) break;
      }
      if (!el) throw new Error('Missing drawer');
      const touch = (type: string, touches: object[]) =>
        el!.dispatchEvent(Object.assign(new Event(type, { bubbles: true, composed: true }), { touches }));
      touch('touchstart', [{ clientY: innerHeight - 10 }]);
      for (let i = 0; i < 6; i++) await frame();
      const at = travelled();
      touch('touchend', []);
      return { at, released: travelled(), snapping: el.parentElement!.style.scrollSnapType };
    });
    const panel = page.locator('[data-vaul-drawer]');
    expect(held.released - held.at).toBeLessThan(40);
    expect(held.snapping).toContain('mandatory');
    await waitForRest(panel);
    await expect(panel).toHaveAttribute('data-open', '');
    expect((await panel.boundingBox())!.y).toBeLessThan(page.viewportSize()!.height - held.at);
  });

  test('a drawer raised onto the keyboard closes as it passes behind it', async ({ page }) => {
    // Only on iOS does UI SDK leave a drawer that's out of sight to the end of its scroll.
    await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { get: () => 'iPhone' }));
    await page.goto('/with-scaled-background?native');
    await page.waitForLoadState('networkidle');
    await openDrawer(page);
    const panel = page.locator('[data-vaul-drawer]');
    await waitForRest(panel);
    const left = await panel.evaluate(async (el: HTMLElement) => {
      const frame = () => new Promise(requestAnimationFrame);
      const host = el.closest<HTMLElement>('[data-slot="drawer-viewport"]')!;
      const touch = (type: string, clientY?: number) => {
        const touches = clientY === undefined ? [] : [{ clientX: 20, clientY }];
        el.dispatchEvent(
          Object.assign(new Event(type, { bubbles: true, composed: true }), { touches, changedTouches: [] }),
        );
      };
      host.style.translate = '0 -200px';
      host.style.scrollSnapType = 'none';
      touch('touchstart', 100);
      touch('touchmove', 200);
      host.scrollTop -= 100;
      await frame();
      await frame();
      touch('touchmove', 300);
      touch('touchend');
      // Out of sight straight away, with the last of its momentum still to go.
      let top = 100;
      for (; top > 10 && el.hasAttribute('data-open'); top--) {
        host.scrollTop = top;
        await frame();
      }
      return top;
    });
    expect(left).toBeGreaterThan(70);
    await expect(panel).toBeHidden();
  });

  for (const [section, title] of [
    ['basics', 'Default drawer'],
    ['gestures', 'Drag tracking and release'],
    ['snap', 'Three snap points'],
  ] as const) {
    test(`${title} keeps native momentum with event logging`, async ({ page }) => {
      await page.goto(`/playground?native#${section}`);
      await page.waitForLoadState('networkidle');
      const card = page.locator(`#${section} div.rounded-xl`).filter({ hasText: title }).last();
      await card.getByRole('button', { name: 'Open' }).tap();
      await expect(page.locator('[data-vaul-drawer][data-open]')).toHaveAttribute('data-driver', 'scroll-snap');
    });
  }

  test('a page swipe can start while the drawer exits', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Trusted touch input requires Chromium');
    await page.goto('/scrollable-page?native');
    await openDrawer(page);
    const start = await page.evaluate(() => window.scrollY);
    const client = await page.context().newCDPSession(page);
    await page.keyboard.press('Escape');
    await touchSwipe(page, { x: 100, y: 240 }, 150, { ms: 100, client });
    await expect.poll(() => page.evaluate(() => window.scrollY), { intervals: [16] }).toBeLessThan(start);
    await expect(page.getByTestId('content')).toBeVisible();
  });

  for (const path of ['/without-scaled-background', '/with-scaled-background', '/scrollable-page']) {
    test(`${path} opens where the pointer driver puts it, and closes`, async ({ page }) => {
      await page.goto(path);
      await openDrawer(page);
      const pointer = (await page.getByTestId('content').boundingBox())!;
      await expect(page.getByTestId('content')).toHaveAttribute('data-driver', 'pointer');

      await page.goto(`${path}?native`);
      await openDrawer(page);
      const content = page.getByTestId('content');
      test.skip((await content.getAttribute('data-driver')) === 'pointer', 'Not a plain bottom drawer');
      const native = (await content.boundingBox())!;
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(native[key] - pointer[key]), key).toBeLessThan(1);
      }
      await page.keyboard.press('Escape');
      await expect(content).toBeHidden();
    });
  }

  for (const name of ['inline', 'percent', 'calc', 'span', 'span-scroll', 'content-box', 'max-centered', 'm-auto']) {
    test(`a floating drawer (${name}) sits where the pointer driver puts it`, async ({ page }) => {
      const boxOf = async (query: string) => {
        await page.goto(`/compat-3${query}`);
        await openDrawer(page, `${name}-trigger`, `${name}-content`);
        return (await page.getByTestId(`${name}-content`).boundingBox())!;
      };
      const pointer = await boxOf('');
      const native = await boxOf('?native');
      await expect(page.getByTestId(`${name}-content`)).toHaveAttribute('data-driver', 'scroll-snap');
      for (const key of ['x', 'y', 'width', 'height'] as const) {
        expect(Math.abs(native[key] - pointer[key]), key).toBeLessThan(1.5);
      }
    });
  }

  test.describe('with a finger', () => {
    test.beforeEach(({ browserName }) => test.skip(browserName !== 'chromium', 'Needs trusted touches'));

    test('drag tracking keeps native momentum and reports each release once', async ({ page }) => {
      await page.goto('/playground?native&clean#gestures');
      await page.waitForLoadState('networkidle');
      const card = page.locator('#gestures div.rounded-xl').filter({ hasText: 'Drag tracking and release' }).last();
      await card.getByRole('button', { name: 'Open' }).tap();
      const drawer = page.getByRole('dialog', { name: 'Drag me' });
      await waitForRest(drawer);
      await expect(drawer).toHaveAttribute('data-driver', 'scroll-snap');
      const rest = (await drawer.boundingBox())!;
      const start = { x: rest.x + rest.width / 2, y: rest.y + 80 };
      const readout = drawer.locator('.tabular-nums');
      const client = await touchSwipe(page, start, 100, { ms: 360, release: false });
      await page.waitForTimeout(200);
      const distance = (await drawer.boundingBox())!.y - rest.y;
      expect(distance).toBeGreaterThan(50);
      expect(Math.abs(parseInt(await readout.innerText()) - (100 * distance) / rest.height)).toBeLessThan(2);
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(readout).toHaveText('0%');
      await waitForRest(drawer);
      await touchSwipe(page, start, 205, { ms: 135, client });
      await expect(drawer).toBeHidden();
      await page.locator('#playground-log button').last().click();
      await expect(page.getByText('onRelease(open=true)', { exact: true })).toHaveCount(1);
      await expect(page.getByText('onRelease(open=false)', { exact: true })).toHaveCount(1);
    });

    test('a swipe down closes it, and it slides out', async ({ page }) => {
      await page.goto('/with-scaled-background?native');
      await openDrawer(page);
      const content = page.getByTestId('content');
      await expect(content).toHaveAttribute('data-driver', 'scroll-snap');
      const box = (await content.boundingBox())!;
      const springs = await trackDrawerSprings(content);
      await touchSwipe(page, { x: box.x + box.width / 2, y: box.y + 60 }, 300);
      await expect(content).toBeHidden();
      // An accepted native dismissal must not start a second spring back to open.
      expect(await springs.jsonValue()).toHaveLength(0);
    });

    test('follows the finger, and settles back from a short slow drag', async ({ page }) => {
      await page.goto('/with-scaled-background?native');
      await openDrawer(page);
      const content = page.getByTestId('content');
      const box = (await content.boundingBox())!;
      const start = { x: box.x + box.width / 2, y: box.y + 60 };
      const client = await touchSwipe(page, start, 80, { ms: 500, release: false });
      const held = (await content.boundingBox())!;
      // Less the few pixels the browser takes to recognize a scroll.
      expect(held.y - box.y).toBeGreaterThan(50);
      expect(held.y - box.y).toBeLessThan(90);
      await page.waitForTimeout(200);
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await waitForRest(content);
      expect(Math.abs((await content.boundingBox())!.y - box.y)).toBeLessThan(1.5);
    });

    test('the scaled background follows the finger', async ({ page }) => {
      await page.goto('/with-scaled-background?native');
      await openDrawer(page);
      const scale = () =>
        page
          .locator('[data-vaul-drawer-wrapper]')
          .evaluate((el) => Number(getComputedStyle(el).transform.match(/matrix\(([^,]+)/)?.[1]));
      await expect.poll(scale).toBeLessThan(1);
      const open = await scale();
      const box = (await page.getByTestId('content').boundingBox())!;
      await touchSwipe(page, { x: box.x + box.width / 2, y: box.y + 60 }, 200, { ms: 400, release: false });
      const dragged = await scale();
      expect(dragged).toBeGreaterThan(open);
      expect(dragged).toBeLessThan(1);
    });

    test('content scrolls with momentum, and only then moves the drawer', async ({ page }) => {
      await page.goto('/playground?native');
      await page.waitForLoadState('networkidle');
      const card = page.locator('div.rounded-xl').filter({ hasText: 'Long scrollable content' }).last();
      await card.getByRole('button', { name: 'Open' }).click();
      const content = page.locator('[data-vaul-drawer][data-open]');
      await waitForRest(content);
      const rest = (await content.boundingBox())!;
      const middle = { x: rest.x + rest.width / 2, y: rest.y + rest.height / 2 };
      const scrolled = () =>
        content.evaluate((el) =>
          Math.max(...[el, ...Array.from(el.querySelectorAll('*'))].map((node) => node.scrollTop)),
        );
      const client = await touchSwipe(page, middle, -250, { ms: 120 });
      await page.waitForTimeout(1000);
      const after = await scrolled();
      // Further than the finger went.
      expect(after).toBeGreaterThan(260);
      expect(Math.abs((await content.boundingBox())!.y - rest.y)).toBeLessThan(1.5);
      await touchSwipe(page, middle, 60, { ms: 500, client });
      await page.waitForTimeout(600);
      expect(await scrolled()).toBeLessThan(after);
      expect(Math.abs((await content.boundingBox())!.y - rest.y)).toBeLessThan(1.5);
    });

    test('one swiped out of sight cannot be pulled back up', async ({ page }) => {
      // As on an iPhone, where UI SDK waits for the scroll to come to rest below the screen.
      await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
      await page.goto('/playground?native');
      await page.waitForLoadState('networkidle');
      const card = page
        .locator('div.rounded-xl')
        .filter({ has: page.getByRole('heading', { name: 'Short content', exact: true }) });
      await card.getByRole('button').last().click();
      const content = page.locator('[data-vaul-drawer][data-open]');
      await waitForRest(content);
      const box = (await content.boundingBox())!;
      const x = box.x + box.width / 2;
      const height = page.viewportSize()!.height;
      // Out of sight, but short of where it's parked.
      const client = await touchSwipe(page, { x, y: box.y + 20 }, 100, { ms: 80, release: false });
      await page.evaluate(() => {
        const host = document.querySelector('[data-vaul-drawer][data-open]')!.parentElement!;
        host.style.scrollSnapType = 'none';
        host.scrollTop = 60;
      });
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(page.locator('[data-vaul-drawer][data-open]')).toHaveCount(0, { timeout: 400 });
      await touchSwipe(page, { x, y: height - 60 }, -300, { client });
      await page.waitForTimeout(400);
      await expect(page.locator('[data-vaul-drawer][data-open]')).toHaveCount(0);
    });

    test('a swipe its owner refuses brings it back, still draggable', async ({ page }) => {
      await page.goto('/controlled?native');
      await openDrawer(page);
      const content = page.getByTestId('content');
      const rest = (await content.boundingBox())!;
      await touchSwipe(page, { x: rest.x + rest.width / 2, y: rest.y + 40 }, 400);
      await page.waitForTimeout(1500);
      await expect(content).toBeVisible();
      expect(Math.abs((await content.boundingBox())!.y - rest.y)).toBeLessThan(1.5);
      const scrolls = await content.evaluate((el) => getComputedStyle(el.parentElement!).overflowY);
      expect(scrolls).toBe('scroll');
    });

    test('swiping nested drawers away puts the ones below back where they were', async ({ page }) => {
      await page.goto('/playground?native');
      await page.waitForLoadState('networkidle');
      const card = page
        .locator('div.rounded-xl')
        .filter({ has: page.getByRole('heading', { name: 'Three levels', exact: true }) });
      await card.getByRole('button').last().click();
      const open = page.locator('[data-vaul-drawer][data-open]');
      const boxes: Array<{ x: number; y: number; width: number; height: number }> = [];
      for (const level of [1, 2, 3]) {
        await expect(open).toHaveCount(level);
        await waitForRest(open.last());
        boxes.push((await open.last().boundingBox())!);
        if (level < 3) await open.last().locator('button[aria-haspopup="dialog"]').first().click();
      }
      for (const level of [2, 1]) {
        const top = (await open.last().boundingBox())!;
        // All the way: a slow machine turns a shorter swipe into too slow a one to close it.
        const down = Math.min(top.height, page.viewportSize()!.height - top.y - 20);
        await touchSwipe(page, { x: top.x + top.width / 2, y: top.y + 12 }, down);
        await expect(open).toHaveCount(level);
        // Recorded each frame: never jumping back to where it was stepped back to.
        const trace = await open.last().evaluate(async (el) => {
          const widths: number[] = [];
          for (let frame = 0; frame < 30; frame++) {
            widths.push(el.getBoundingClientRect().width);
            await new Promise((resolve) => requestAnimationFrame(resolve));
          }
          return widths;
        });
        for (let i = 1; i < trace.length; i++) expect(trace[i]!).toBeGreaterThan(trace[i - 1]! - 0.5);
        const box = (await open.last().boundingBox())!;
        for (const key of ['x', 'y', 'width', 'height'] as const) {
          expect(Math.abs(box[key] - boxes[level - 1]![key]), key).toBeLessThan(1);
        }
      }
    });

    test('data-vaul-no-drag areas do not drag the drawer', async ({ page }) => {
      await page.goto('/playground?native');
      await page.waitForLoadState('networkidle');
      const card = page.locator('div.rounded-xl').filter({ hasText: 'data-vaul-no-drag' }).last();
      await card.getByRole('button').last().click();
      const area = page.locator('[data-vaul-drawer] [data-vaul-no-drag]').first();
      await area.waitFor();
      const content = page.locator('[data-vaul-drawer][data-open]');
      await waitForRest(content);
      const rest = (await content.boundingBox())!;
      const box = (await area.boundingBox())!;
      await touchSwipe(page, { x: box.x + box.width / 2, y: box.y + box.height / 2 }, 200);
      await page.waitForTimeout(500);
      expect(Math.abs((await content.boundingBox())!.y - rest.y)).toBeLessThan(1.5);
    });
  });

  test.describe('drawers that need JavaScript keep it', () => {
    for (const path of ['/with-modal-false']) {
      test(path, async ({ page }) => {
        await page.goto(`${path}?native`);
        await openDrawer(page);
        await expect(page.getByTestId('content')).toHaveAttribute('data-driver', 'pointer');
      });
    }
  });
});

// The scroll stops at the open position, and only from there does Vaul's stretch move the drawer.
for (const title of ['Default drawer', 'From the top', 'From the left', 'From the right']) {
  test(`${title}: the scroll range ends at the open position`, async ({ page, browserName }) => {
    // Blink drives side and top drawers from JavaScript; see below.
    test.skip(browserName === 'chromium' && title !== 'Default drawer', 'Native scrolling in WebKit only');
    await page.goto('/playground?native&clean');
    await page.waitForLoadState('networkidle');
    const card = page
      .locator('div.rounded-xl')
      .filter({ has: page.getByRole('heading', { name: title, exact: true }) });
    await card.first().getByRole('button').last().click();
    const drawer = page.locator('[data-vaul-drawer][data-open]').last();
    await expect(drawer).toHaveAttribute('data-driver', 'scroll-snap');
    await waitForRest(drawer);
    const result = await drawer.evaluate((el) => {
      const host = el.closest<HTMLElement>('[data-slot="drawer-viewport"]')!;
      const open = host.scrollTop;
      host.scrollTop = open + 200;
      const max = host.scrollTop;
      host.scrollTop = open;
      return {
        room: max - open,
        overscroll: getComputedStyle(host).overscrollBehaviorY,
        shadow: getComputedStyle(el, '::after').boxShadow,
      };
    });
    expect(result.room).toBe(0);
    // The browser's elastic overscroll would give way far more than Vaul's friction.
    expect(result.overscroll).toBe('none');
    // Which leaves nothing for shadows to fill, and they'd make its layer 480px taller.
    expect(result.shadow).toBe('none');
  });
}

test('shadows fill what the browser’s own stretch shows below a non-dismissible drawer', async ({ page }) => {
  test.skip(page.viewportSize()!.height < 500, 'Snap points need a taller viewport');
  await page.goto('/with-snap-points?native-locked');
  await openDrawer(page);
  const look = await page.getByTestId('content').evaluate((el) => ({
    driver: el.dataset.driver,
    color: getComputedStyle(el).backgroundColor,
    shadow: getComputedStyle(el, '::after').boxShadow,
  }));
  expect(look.driver).toBe('scroll-snap');
  expect(look.shadow).toContain(look.color);
});

test('pulling up and reversing leaves no transform behind, and a swipe down still closes it', async ({
  page,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Trusted touch input requires Chromium');
  await page.goto('/playground?native&clean#gestures');
  await page.waitForLoadState('networkidle');
  const card = page.locator('#gestures div.rounded-xl').filter({ hasText: 'Drag tracking and release' }).last();
  await card.getByRole('button', { name: 'Open' }).tap();
  const drawer = page.locator('[data-vaul-drawer][data-open]');
  await expect(drawer).toHaveAttribute('data-driver', 'scroll-snap');
  await waitForRest(drawer);
  const box = (await drawer.boundingBox())!;
  const from = { x: 155, y: Math.round(box.y) + 260 };
  const travel = async () => box.y - (await drawer.boundingBox())!.y;
  // Down, then back up past the press point, without lifting.
  const client = await touchSwipe(page, from, 110, { ms: 220, release: false });
  await expect.poll(travel).toBeLessThan(-60);
  for (const pull of [-60, 0, 90, 180]) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: from.x, y: from.y - pull }],
    });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(travel).toBeCloseTo(0, 0);
  const styles = await drawer.evaluate((el) => {
    const host = el.parentElement!;
    return [host.style.transform, el.getAnimations().filter((a) => a.timeline === document.timeline).length];
  });
  expect(styles).toEqual(['', 0]);
  // Straight up, from rest: Vaul's friction, about 26px for 200px, not the browser's give.
  const up = await touchSwipe(page, from, -200, { ms: 200, release: false });
  expect(await travel()).toBeGreaterThan(18);
  expect(await travel()).toBeLessThan(34);
  await up.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(travel).toBeCloseTo(0, 0);
  await page.waitForTimeout(300);
  await touchSwipe(page, from, 205, { ms: 135 });
  await expect(drawer).toBeHidden();
});

test('a pan starting above a blurred input drawer cannot drag it', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Trusted vertical pan');
  await page.goto('/playground?native&clean#forms');
  await page.waitForLoadState('networkidle');
  await page.locator('#forms div.rounded-xl').first().getByRole('button', { name: 'Open', exact: true }).first().tap();
  const content = page.locator('[data-vaul-drawer][data-open]').last();
  await waitForRest(content);
  const field = content.locator('input');
  await field.tap();
  await field.blur();
  const { x, y, width } = (await content.boundingBox())!;
  const box = (await field.boundingBox())!;
  const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  const drag = await touchSwipe(page, from, y - from.y - 30, { ms: 260, release: false });
  expect(Math.abs((await content.boundingBox())!.y - y)).toBeLessThan(1);
  await drag.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  const start = { x: x + width / 2, y: y - 120 };
  const client = await touchSwipe(page, start, 90, { ms: 260, release: false, client: drag });
  expect(Math.abs((await content.boundingBox())!.y - y)).toBeLessThan(1);
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.touchscreen.tap(start.x, start.y);
  await expect(content).toBeHidden();
});

for (const edge of ['bottom', 'top', 'left', 'right'] as const) {
  test(`${edge} tracks the swipe toward its edge and dismisses`, async ({ page, browserName }) => {
    await page.goto('/playground?native&clean#directions');
    await page.waitForLoadState('networkidle');
    const card = page
      .locator('#directions div.rounded-xl')
      .filter({ hasText: 'From the ' + edge })
      .last();
    const trigger = card.getByRole('button', { name: 'Open' });
    await trigger.tap();
    const content = page.locator('[data-vaul-drawer][data-open]').last();
    const host = page
      .locator('[data-slot="drawer-viewport"]')
      .filter({ has: page.locator('[data-vaul-drawer][data-open]') })
      .last();
    if (browserName === 'chromium' && edge !== 'bottom') {
      // Blink applies momentum in screen coordinates to a transformed scroller.
      await expect(content).toHaveAttribute('data-driver', 'pointer');
      await waitForRest(content);
      const box = (await content.boundingBox())!;
      const horizontal = edge === 'left' || edge === 'right';
      const sign = edge === 'left' || edge === 'top' ? -1 : 1;
      const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      if (horizontal) {
        const area = content.locator('.overflow-y-auto').first();
        await touchSwipe(page, from, -140);
        await expect.poll(() => area.evaluate((el) => el.scrollTop)).toBeGreaterThan(50);
      }
      const cdp = await page.context().newCDPSession(page);
      const x = horizontal ? (sign === 1 ? box.x + 40 : box.x + box.width - 40) : from.x;
      const y = horizontal ? from.y : box.y + box.height - 40;
      for (let i = 0; i <= 12; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: i ? 'touchMove' : 'touchStart',
          touchPoints: [{ x: horizontal ? x + sign * i * 20 : x, y: horizontal ? y : y - i * 20 }],
        });
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(content).toBeHidden();
      return;
    }
    const sheet = host.locator(':scope > [data-driver="scroll-snap"]');
    await expect(sheet).toBeVisible();
    await waitForRest(sheet);
    const horizontal = edge === 'left' || edge === 'right';
    const sign = edge === 'left' || edge === 'top' ? -1 : 1;
    const distance = async () =>
      content.evaluate((el, edge) => {
        const b = el.getBoundingClientRect();
        return { top: -b.y, bottom: b.bottom - innerHeight, left: -b.x, right: b.right - innerWidth }[edge];
      }, edge);
    const box = (await content.boundingBox())!;
    const size = horizontal ? box.width : box.height;
    const resting = await distance();
    expect(Math.abs(resting)).toBeLessThan(1);
    const full = await host.evaluate((el) => el.scrollTop);
    expect(full).toBeCloseTo(Math.round(size) + 120, 0);
    // Compare equal distances along the scroll axis, independently of
    // browser gesture recognition. The overlay follows the same timeline.
    await host.evaluate((el) => {
      el.dispatchEvent(new Event('touchstart'));
      el.style.scrollSnapType = 'none';
      el.scrollTop -= 90;
    });
    await expect.poll(distance).toBeCloseTo(resting + 90, 0);
    await expect
      .poll(() =>
        page
          .locator('[data-vaul-overlay][data-open]')
          .last()
          .evaluate((el) => Number(getComputedStyle(el).opacity)),
      )
      .toBeCloseTo(1 - 90 / size, 1);
    await host.evaluate((el, full) => {
      el.scrollTop = full;
      el.style.scrollSnapType = 'y mandatory';
      el.dispatchEvent(new Event('touchend'));
    }, full);
    await expect.poll(distance).toBeCloseTo(resting, 0);
    // Pull away from the closed edge, reverse, and release at rest.
    // Side drawers are pulled by their content, which scrolls the other way.
    const pull = await content.evaluate(
      (sheet, { horizontal, sign }) => {
        const el = (horizontal && sheet.querySelector<HTMLElement>('.overflow-y-auto')) || sheet;
        const box = el.getBoundingClientRect();
        const finger = (type: string, amount: number) => {
          const touch = {
            clientX: box.x + box.width / 2 - (horizontal ? sign * amount : 0),
            clientY: box.y + box.height / 2 - (horizontal ? 0 : sign * amount),
            target: el,
            identifier: 1,
          };
          const event = new Event(type, { bubbles: true, cancelable: true });
          Object.assign(event, { touches: type === 'touchcancel' ? [] : [touch], changedTouches: [touch] });
          el.dispatchEvent(event);
          const b = el.getBoundingClientRect();
          return sign * (horizontal ? box.x - b.x : box.y - b.y);
        };
        finger('touchstart', 0);
        const movement = [4, 100, 200, 100].map((d) => finger('touchmove', d));
        movement.push(finger('touchcancel', 100));
        return movement;
      },
      { horizontal, sign },
    );
    // Past the open position it stretches with Vaul's friction from the first pixel on: each one
    // moves it less, and reversing undoes the stretch, which is over 10px early, where the browser
    // noticed the finger and scrolls again. Letting go starts from where it was.
    const dampen = (d: number) => 36 * (1 - 1 / ((d * 0.55) / 36 + 1));
    [4, 100, 200, 94.7, 94.7].forEach((d, i) => expect(pull[i]).toBeCloseTo(dampen(d), 0));
    await expect.poll(distance).toBeCloseTo(resting, 0);
    // Simulate native snap completion. The SDK should be open through
    // finger-up and dismiss only after the viewport has moved offscreen.
    await host.evaluate((el) => {
      el.dispatchEvent(new Event('touchstart'));
      el.dispatchEvent(new Event('touchmove'));
      el.style.scrollSnapType = 'none';
      el.scrollTop = 180;
      el.dispatchEvent(new Event('scroll'));
    });
    await expect(content).toHaveAttribute('data-open', '');
    await host.evaluate((el) => {
      el.dispatchEvent(new Event('touchend'));
      el.scrollTop = 0;
      el.dispatchEvent(new Event('scrollend'));
    });
    await expect(sheet).toBeHidden();
    await expect(trigger).toBeFocused();
  });
}

test('scrolling the content of a side drawer does not stretch it', async ({ page, browserName }) => {
  test.skip(browserName === 'chromium', 'Native scrolling in WebKit only');
  await page.goto('/playground?native&clean#directions');
  await page.waitForLoadState('networkidle');
  const card = page.locator('#directions div.rounded-xl').filter({ hasText: 'From the right' }).last();
  await card.getByRole('button', { name: 'Open' }).tap();
  const content = page.locator('[data-vaul-drawer][data-open]').last();
  await waitForRest(page.locator('[data-slot="drawer-viewport"] > [data-driver="scroll-snap"]').last());
  const moved = await content.evaluate((sheet) => {
    const el = sheet.querySelector<HTMLElement>('.overflow-y-auto')!;
    const rest = sheet.getBoundingClientRect().x;
    const finger = (type: string, x: number, y: number) => {
      const touch = { clientX: x, clientY: y, target: el, identifier: 1 };
      const event = Object.assign(new Event(type, { bubbles: true }), {
        touches: type === 'touchend' ? [] : [touch],
        changedTouches: [touch],
      });
      el.dispatchEvent(event);
      return rest - sheet.getBoundingClientRect().x;
    };
    finger('touchstart', 300, 400);
    // Down the content, drifting away from the edge the drawer is at.
    const result = [finger('touchmove', 296, 380), finger('touchmove', 240, 250)];
    finger('touchend', 240, 250);
    return result;
  });
  expect(moved).toEqual([0, 0]);
});

test('a list that starts scrolling at the last stop can hand a pull back to the drawer on iOS', async ({ page }) => {
  test.skip(page.viewportSize()!.height < 500, 'The sheet needs room above its 355px stop');
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
  await page.goto('/with-snap-points?native');
  await openDrawer(page);
  const content = page.getByTestId('content');
  const host = content.locator('..');
  await host.evaluate((el) => (el.scrollTop = el.scrollHeight));
  await expect(page.getByTestId('active-snap-index')).toHaveText('2');
  await expect(content).toHaveAttribute('data-scroll-guard', '');
  const list = content.locator('.overflow-y-auto');
  await expect(list).toHaveCSS('overscroll-behavior-y', 'auto');
  // A dynamic opt-out may live on the list or on a wrapper around it.
  for (const target of [list, content]) {
    await target.evaluate((el) => el.setAttribute('data-vaul-no-drag', ''));
    await expect(list).toHaveCSS('overscroll-behavior-y', 'contain');
    await target.evaluate((el) => el.setAttribute('data-vaul-no-drag', 'false'));
    await expect(list).toHaveCSS('overscroll-behavior-y', 'auto');
  }
  await expect(host).toHaveCSS('overscroll-behavior-y', 'none');
});

test('a handle stays tappable when the native sheet is taller than its last stop', async ({ page }) => {
  test.skip(page.viewportSize()!.height < 500, 'The sheet needs room above its 355px stop');
  // Exercise the iOS hit-testing path on engines with scroll timelines but no touch callout.
  await page.addInitScript(() => {
    const supports = CSS.supports.bind(CSS);
    CSS.supports = (property: string, value?: string) =>
      property === '-webkit-touch-callout: none' ||
      (value === undefined ? supports(property) : supports(property, value));
  });
  await page.goto('/with-handle?native');
  const content = page.getByTestId('content');
  await waitForRest(content);
  await expect(content.locator('..')).toHaveAttribute('data-vaul-clip', '');
  const handle = page.getByTestId('handle');
  for (const index of ['1', '0']) {
    const box = (await handle.boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
    await expect(page.getByTestId('active-snap-index')).toHaveText(index);
    await waitForRest(content);
  }
});

test('the page stays dimmed at the highest stop of a drawer that is taller than it', async ({ page }) => {
  test.skip(page.viewportSize()!.height < 500, 'The sheet needs room above its 355px stop');
  await page.goto('/with-handle?native');
  const content = page.getByTestId('content');
  const dim = () =>
    page.locator('[data-vaul-overlay]').evaluate((overlay) => Number(getComputedStyle(overlay).opacity));
  await waitForRest(content);
  expect(await dim()).toBeCloseTo(0, 1);
  await page.getByTestId('handle').click();
  await expect(page.getByTestId('active-snap-index')).toHaveText('1');
  await waitForRest(content);
  await page.waitForTimeout(100);
  expect(await dim()).toBeCloseTo(1, 1);
});

test.describe('Snap points scroll natively', () => {
  // The page's 355px stop doesn't fit under the full-height one on a landscape phone.
  test.skip(({ viewport }) => (viewport?.height ?? 0) < 500, 'Snap points need a taller viewport');

  const index = (page: Page) => page.getByTestId('active-snap-index');
  const dragFrom = async (page: Page, dy: number, client: CDPSession) => {
    const box = (await page.getByTestId('content').boundingBox())!;
    await touchSwipe(page, { x: 40, y: box.y + 60 }, dy, { ms: 400, client });
    await waitForRest(page.getByTestId('content'));
  };

  test.beforeEach(async ({ page }) => {
    await page.goto('/with-snap-points?native');
    await page.getByTestId('trigger').click();
    await waitForRest(page.getByTestId('content'));
  });

  test('a bottom drawer with snap points moves by native scrolling', async ({ page }) => {
    await expect(page.getByTestId('content')).toHaveAttribute('data-driver', 'scroll-snap');
    await expect(index(page)).toHaveText('0');
  });

  test('below the last stop, taps around the drawer reach the page', async ({ page }) => {
    const target = await page.evaluate(() => {
      const el = document.elementFromPoint(innerWidth / 2, 60);
      return el?.closest('[data-slot="drawer-viewport"]') ? 'viewport' : el?.tagName;
    });
    expect(target).toBe('DIV');
    await page.touchscreen.tap(20, 60);
    await expect(page.getByTestId('content')).toBeVisible();
    await expect(page.locator('[inert]')).toHaveCount(0);
  });

  test('touching a drawer leaves app scroll animations alone', async ({ page }) => {
    const changed = await page.getByTestId('content').evaluate((el) => {
      const timeline = el.getAnimations().find((animation) => animation.timeline !== document.timeline)?.timeline;
      if (!timeline) throw new Error('Missing native scroll timeline');
      const own = el.animate({ color: ['red', 'black'] }, { timeline, fill: 'both', easing: 'linear(0,0.5,1)' });
      const end = () => String((own as Animation & { rangeEnd?: unknown }).rangeEnd);
      const initial = end();
      let scans = 0;
      const all = document.getAnimations.bind(document);
      const local = el.getAnimations.bind(el);
      document.getAnimations = () => {
        scans++;
        return all();
      };
      el.getAnimations = () => {
        scans++;
        return local();
      };
      el.parentElement!.dispatchEvent(new Event('touchstart', { bubbles: true }));
      const result = scans > 0 || end() !== initial || (initial !== 'normal' && initial !== 'undefined');
      own.cancel();
      return result;
    });
    expect(changed).toBe(false);
  });

  test('dimming follows the scroll position with plain linear keyframes', async ({ page }) => {
    const overlay = page.locator('[data-vaul-overlay]');
    const host = page.locator('[data-slot="drawer-viewport"]').filter({ has: page.getByTestId('content') });
    const easing = await overlay.evaluate(
      (el) =>
        el
          .getAnimations()
          .find((animation) => animation.timeline !== document.timeline)
          ?.effect?.getTiming().easing,
    );
    expect(easing).toBe('linear');
    const middle = await host.evaluate((el) => {
      el.dispatchEvent(new Event('touchstart'));
      el.style.scrollSnapType = 'none';
      // First stop is 148px, second is 355px.
      return el.scrollTop + 355 - 148;
    });
    const opacity = () => overlay.evaluate((el) => Number(getComputedStyle(el).opacity));
    for (const fraction of [0.5, 1, 0]) {
      await host.evaluate(
        (el, { middle, fraction }) => {
          el.scrollTop = middle + (el.scrollHeight - el.clientHeight - middle) * fraction;
        },
        { middle, fraction },
      );
      await expect.poll(opacity).toBeCloseTo(fraction, 2);
    }
  });

  test('a controlled native swipe settles without a second spring', async ({ page }) => {
    const content = page.getByTestId('content');
    const host = page.locator('[data-slot="drawer-viewport"]').filter({ has: content });
    const first = await host.evaluate((el) => el.scrollTop);
    const springs = await trackDrawerSprings(content);
    // Let the browser reach each stop as it does before reporting scrollend. Skip the middle
    // stop in both directions, crossing the boundary where the page becomes modal.
    await host.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(index(page)).toHaveText('2');
    await host.evaluate((el, top) => (el.scrollTop = top), first);
    await expect(index(page)).toHaveText('0');
    expect(await springs.jsonValue()).toHaveLength(0);
  });

  test('slow drags step through the stops and close from the first', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Trusted touch input requires Chromium');
    const client = await page.context().newCDPSession(page);
    await dragFrom(page, -180, client);
    await expect(index(page)).toHaveText('1');
    // The scroll-linked dimming starts at this stop, not a little below it.
    const overlay = page.locator('[data-vaul-overlay]');
    expect(await overlay.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeLessThan(0.002);
    await dragFrom(page, -300, client);
    await expect(index(page)).toHaveText('2');
    // Dimmed at the last stop, the page is blocked again and a tap on it closes the drawer.
    await expect(page.locator('[data-vaul-overlay]')).toHaveAttribute('data-vaul-snap-points-overlay', 'true');
    await dragFrom(page, 250, client);
    await expect(index(page)).toHaveText('1');
    await dragFrom(page, 180, client);
    await expect(index(page)).toHaveText('0');
    const box = (await page.getByTestId('content').boundingBox())!;
    await touchSwipe(page, { x: 40, y: box.y + 60 }, 150, { ms: 400, client });
    await expect(page.getByTestId('content')).toBeHidden();
  });

  const flickToFullHeight = async (page: Page) => {
    const content = page.getByTestId('content');
    const box = (await content.boundingBox())!;
    const client = await touchSwipe(page, { x: 40, y: box.y + 60 }, -320, { ms: 60 });
    await expect(index(page)).toHaveText('2');
    await waitForRest(content);
    const full = (await content.boundingBox())!;
    return { client, from: { x: 40, y: full.y + 60 } };
  };

  test('a fast downward flick from full height skips the lower stops and dismisses once', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Trusted touch input requires Chromium');
    const { client, from } = await flickToFullHeight(page);
    const distance = Math.round(page.viewportSize()!.height * 0.2);
    await touchSwipe(page, from, distance, { ms: distance / 2, client });
    await expect(page.getByTestId('content')).toBeHidden();
    await expect(page.getByTestId('close-requests')).toHaveText('1');
  });

  test('pausing after a fast drag restores the middle stop', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Trusted touch input requires Chromium');
    const { client, from } = await flickToFullHeight(page);
    await touchSwipe(page, from, 400, { ms: 130, client, release: false });
    await page.waitForTimeout(150);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect(index(page)).toHaveText('1');
    await expect(page.getByTestId('close-requests')).toHaveText('0');
  });

  test('at the last stop, a tap on the dimmed page closes it', async ({ page, browserName }) => {
    test.skip(browserName !== 'chromium', 'Trusted touch input requires Chromium');
    await flickToFullHeight(page);
    await page.touchscreen.tap(20, 10);
    await expect(page.getByTestId('content')).toBeHidden();
  });
});

test.describe('Dragging on iOS', () => {
  /**
   * Drags along the positions in `path`. With `slop`, the drawer is scrolled along as Safari would:
   * from when the finger is that far on its way. Without, the browser never takes over.
   */
  const drag = (
    page: Page,
    path: number[],
    { ms = 200, release = true, pause = 0, from: selector = '', slop = -1, axis = 'y' as 'x' | 'y' } = {},
  ) =>
    page
      .locator('[data-vaul-drawer][data-open]')
      .last()
      .evaluate(
        async (el, { path, ms, release, pause, selector, slop, axis }) => {
          const host = el.closest<HTMLElement>('[data-slot="drawer-viewport"]')!;
          const start = selector ? el.querySelector(selector)! : el;
          const at = () => {
            const box = el.getBoundingClientRect();
            return axis === 'x' ? box.left : box.top;
          };
          const finger = (type: string, to: number) => {
            const point = axis === 'x' ? { clientX: 200 + to, clientY: 300 } : { clientX: 40, clientY: 400 + to };
            const touch = { ...point, target: start, identifier: 1 };
            const event = Object.assign(new Event(type, { bubbles: true, composed: true, cancelable: true }), {
              touches: type === 'touchend' ? [] : [touch],
              changedTouches: [touch],
            });
            start.dispatchEvent(event);
            if (event.defaultPrevented) throw new Error('Keeps the browser from scrolling');
          };
          const pressed = at();
          finger('touchstart', path[0]!);
          // What follows the scroll does from the next frame.
          await new Promise(requestAnimationFrame);
          const caught = at();
          const scrolled = host.scrollTop;
          const began = performance.now();
          const trail: { finger: number; moved: number }[] = [];
          // It may go slightly further, as slowing down for the last frame would end the flick.
          let part = 0;
          let to = path[0]!;
          while (part < 1) {
            await new Promise(requestAnimationFrame);
            part = (performance.now() - began) / ms;
            const leg = Math.min(path.length - 2, Math.floor(part * (path.length - 1)));
            to = path[leg]! + (path[leg + 1]! - path[leg]!) * (part * (path.length - 1) - leg);
            finger('touchmove', to);
            const moved = to - path[0]!;
            if (slop >= 0 && Math.abs(moved) > slop) host.scrollTop = scrolled - moved + Math.sign(moved) * slop;
            trail.push({ finger: to - path[0]!, moved: at() - caught });
          }
          const held = at();
          if (pause) await new Promise((resolve) => setTimeout(resolve, pause));
          const result = { pressed, caught, held, trail };
          if (!release) return { ...result, released: held, dim: 0, speed: undefined };
          finger('touchend', to);
          const slide = el
            .getAnimations()
            .find((a) => a.timeline === document.timeline && (a.effect as KeyframeEffect).getKeyframes()[0]?.translate);
          const frames = (slide?.effect as KeyframeEffect | undefined)?.getKeyframes();
          const away = (index: number) => parseFloat(String(frames![index]!.translate).split(' ')[1]!);
          const step = Number(slide?.effect?.getTiming().duration) / ((frames?.length ?? 0) - 1);
          const overlay = document.querySelector('[data-vaul-overlay]');
          return {
            ...result,
            released: at(),
            dim: overlay ? Number(getComputedStyle(overlay).opacity) : 0,
            /** How fast it sets off, in px per ms, down being positive. */
            speed: frames && (away(1) - away(0)) / step,
          };
        },
        { path, ms, release, pause, selector, slop, axis },
      );
  const lift = (page: Page) =>
    page
      .locator('[data-vaul-drawer][data-open]')
      .last()
      .evaluate((el) =>
        el.dispatchEvent(Object.assign(new Event('touchend', { bubbles: true, composed: true }), { touches: [] })),
      );

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
    await page.goto('/with-scaled-background?native');
    const follows = await page.evaluate(
      () => 'ScrollTimeline' in window && 'onscrollend' in window && CSS.supports('display', 'grid-lanes'),
    );
    test.skip(!follows, 'Safari 26.4 and up');
  });

  test.describe('without snap points', () => {
    test('stays under the finger from the first pixels, and stretches past open', async ({ page }) => {
      await openDrawer(page);
      const { trail } = await drag(page, [0, 90, -120, 40], { ms: 900, release: false });
      const down = trail.filter(({ finger }) => finger >= 3);
      expect(down.length).toBeGreaterThan(5);
      // It's scrolled by whole pixels.
      for (const { finger, moved } of down) expect(Math.abs(moved - finger)).toBeLessThan(1.1);
      // Past open it's held back more and more, with no jump on the way in or out.
      const up = trail.filter(({ finger }) => finger < 0);
      expect(up.length).toBeGreaterThan(5);
      for (const { finger, moved } of up) {
        const stretch = 36 * (1 - 1 / ((-finger * 0.55) / 36 + 1));
        expect(Math.abs(-moved - stretch)).toBeLessThan(1.1);
      }
      await page.waitForTimeout(150);
      await lift(page);
      const content = page.getByTestId('content');
      await waitForRest(content);
      const host = content.locator('xpath=ancestor::*[@data-slot="drawer-viewport"]');
      expect(await host.evaluate((el) => el.style.transform)).toBe('translateY(0px)');
    });

    test('springs back from rest, and can be caught on the way', async ({ page }) => {
      await openDrawer(page);
      const content = page.getByTestId('content');
      const { y } = (await content.boundingBox())!;
      const up = await drag(page, [0, -160], { ms: 400 });
      // Held back this far past open, hardly anything of the finger's speed is left.
      expect(Math.abs(up.speed!)).toBeLessThan(0.3);
      expect(Math.abs(up.released - up.held)).toBeLessThan(1.1);
      await page.waitForTimeout(60);
      const again = await drag(page, [0, -20], { ms: 80, release: false });
      expect(Math.abs(again.caught - again.pressed)).toBeLessThan(4);
      expect(again.held).toBeLessThan(again.caught);
      await lift(page);
      await expect.poll(async () => Math.abs((await content.boundingBox())!.y - y)).toBeLessThan(0.5);
    });

    test('the page behind comes back along with it, off the main thread', async ({ page }) => {
      await openDrawer(page);
      await drag(page, [0, 120], { ms: 500 });
      const moved = await page.locator('[data-vaul-drawer-wrapper]').evaluate((el) =>
        el.getAnimations().flatMap((a) => {
          const frames = (a.effect as KeyframeEffect).getKeyframes();
          const [first] = frames;
          return a.timeline === document.timeline && first ? [[first.scale, first.transform, frames.length]] : [];
        }),
      );
      // Safari animates a variable on the main thread, and a transform on the compositor.
      expect(moved.some(([scale, transform]) => scale || transform)).toBe(true);
    });

    test('a short slow drag returns, a flick closes it from where it’s let go of', async ({ page }) => {
      await openDrawer(page);
      const content = page.getByTestId('content');
      const { y } = (await content.boundingBox())!;
      const slow = await drag(page, [0, 40], { ms: 300, pause: 150 });
      expect(Math.abs(slow.speed!)).toBeLessThan(0.1);
      expect(Math.abs(slow.released - slow.held)).toBeLessThan(1);
      await waitForRest(content);
      expect((await content.boundingBox())!.y).toBeCloseTo(y, 0);
      const flick = await drag(page, [0, 110], { ms: 110 });
      // As fast as the finger, or a little slower so that it's seen to leave.
      expect(flick.speed!).toBeGreaterThan(0.5);
      expect(flick.speed!).toBeLessThan(2);
      expect(Math.abs(flick.released - flick.held)).toBeLessThan(1);
      await expect(content).toBeHidden();
      // And opens again as before.
      await openDrawer(page);
      expect((await content.boundingBox())!.y).toBeCloseTo(y, 0);
    });

    test('leaves the finger to the browser in a focused field', async ({ page }) => {
      await page.goto('/callbacks?native');
      await openDrawer(page);
      await waitForRest(page.getByTestId('content'));
      await page.getByTestId('input').focus();
      const { held, pressed } = await drag(page, [0, 30], { from: '[data-testid="input"]' });
      expect(held).toBeCloseTo(pressed, 2);
    });
  });

  test('side drawers follow it sideways, and stay put as their content scrolls', async ({ page, browserName }) => {
    test.skip(browserName === 'chromium', 'Blink drives side drawers from JavaScript');
    await page.goto('/playground?native&clean#directions');
    await page.waitForLoadState('networkidle');
    const card = page.locator('#directions div.rounded-xl').filter({ hasText: 'From the left' }).last();
    await card.getByRole('button', { name: 'Open' }).click();
    const content = page.locator('[data-vaul-drawer][data-open]').last();
    await waitForRest(content);
    const closing = await drag(page, [0, -50], { axis: 'x', release: false });
    for (const { finger, moved } of closing.trail.filter(({ finger }) => finger <= -3))
      expect(Math.abs(moved - finger)).toBeLessThan(1.1);
    await page.waitForTimeout(150);
    await lift(page);
    await waitForRest(content);
    const stretched = await drag(page, [0, 120], { axis: 'x' });
    expect(stretched.held - stretched.pressed).toBeGreaterThan(15);
    expect(stretched.held - stretched.pressed).toBeLessThan(36);
    await waitForRest(content);
    const { held, pressed } = await drag(page, [0, -120], { axis: 'y', release: false });
    expect(held).toBe(pressed);
  });

  test.describe('between snap points', () => {
    test.skip(({ viewport }) => (viewport?.height ?? 0) < 500, 'Snap points need a taller viewport');

    test.beforeEach(async ({ page }) => {
      await page.goto('/with-snap-points?native');
      await openDrawer(page);
    });
    const toTop = async (page: Page) => {
      const content = page.getByTestId('content');
      await drag(page, [0, -Math.round((await content.boundingBox())!.y)], { ms: 500, pause: 150 });
      await waitForRest(content);
      await expect(page.getByTestId('active-snap-index')).toHaveText('2');
    };

    test('goes on at the finger’s speed from where it left it', async ({ page }) => {
      const content = page.getByTestId('content');
      const index = page.getByTestId('active-snap-index');
      const up = await drag(page, [0, -130]);
      // 130px in 200ms.
      expect(Math.abs(up.speed! + 0.65)).toBeLessThan(0.25);
      expect(Math.abs(up.released - up.held)).toBeLessThan(1.1);
      // The app hears of the snap point as the finger lifts, like in v1.
      await expect(index).toHaveText('1', { timeout: 300 });
      await waitForRest(content);
      expect((await content.boundingBox())!.y).toBeCloseTo(page.viewportSize()!.height - 355, 0);

      const down = await drag(page, [0, 130]);
      expect(Math.abs(down.speed! - 0.65)).toBeLessThan(0.25);
      expect(Math.abs(down.released - down.held)).toBeLessThan(1.1);
      await expect(index).toHaveText('0', { timeout: 300 });
      await waitForRest(content);
      expect((await content.boundingBox())!.y).toBeCloseTo(page.viewportSize()!.height - 148, 0);
    });

    test('goes one stop further for a flick, and to the closest one without', async ({ page }) => {
      const content = page.getByTestId('content');
      const index = page.getByTestId('active-snap-index');
      // Not halfway to the next stop, 207px up.
      await drag(page, [0, -60], { ms: 90 });
      await waitForRest(content);
      await expect(index).toHaveText('1');
      await drag(page, [0, -60], { ms: 300, pause: 150 });
      await waitForRest(content);
      await expect(index).toHaveText('1');
      await drag(page, [0, 130], { ms: 400, pause: 150 });
      await waitForRest(content);
      await expect(index).toHaveText('0');
      await drag(page, [0, 60], { ms: 90 });
      await expect(content).toBeHidden();
    });

    test('let go of near the lowest stop while still moving down, it lands there', async ({ page }) => {
      await toTop(page);
      const content = page.getByTestId('content');
      const { height } = page.viewportSize()!;
      const top = Math.round((await content.boundingBox())!.y);
      // Slowly enough by the end not to be a flick, and on its way past the stop, which shows 148px.
      const distance = height - 105 - top;
      await drag(page, [0, distance - 50, distance], { ms: 600, slop: 0 });
      await waitForRest(content);
      await expect(page.getByTestId('active-snap-index')).toHaveText('0');
      expect((await content.boundingBox())!.y).toBeCloseTo(height - 148, 0);
    });

    test('the overlay dims along with it, not ahead of it', async ({ page }) => {
      const content = page.getByTestId('content');
      await drag(page, [0, -130]);
      await waitForRest(content);
      const distance = Math.round((await content.boundingBox())!.y * 0.6);
      const { dim } = await drag(page, [0, -distance], { ms: 400 });
      expect(dim).toBeGreaterThan(0.5);
      expect(dim).toBeLessThan(0.8);
      await waitForRest(content);
      const overlay = page.locator('[data-vaul-overlay]');
      await expect.poll(() => overlay.evaluate((el) => Number(getComputedStyle(el).opacity))).toBeCloseTo(1, 2);
    });

    test('content at the top stop scrolls up, and moves the drawer from its top down', async ({ page }) => {
      await toTop(page);
      const list = '.overflow-y-auto';
      const scrolls = await page.locator(list).evaluate((el) => el.scrollHeight > el.clientHeight + 60);
      test.skip(!scrolls, 'It all fits');
      const up = await drag(page, [0, -80], { from: list });
      expect(up.held).toBeCloseTo(up.pressed, 2);
      const down = await drag(page, [0, 80], { from: list, release: false });
      expect(Math.abs(down.held - down.pressed - down.trail.at(-1)!.finger)).toBeLessThan(1);
      await page.waitForTimeout(150);
      await lift(page);
      await waitForRest(page.getByTestId('content'));
      // Scrolled down, it's the content's.
      await page.locator(list).evaluate((el) => (el.scrollTop = 60));
      const back = await drag(page, [0, 40], { from: list });
      expect(back.held).toBeCloseTo(back.pressed, 2);
    });

    test('taken along by its content, it lands the same way', async ({ page }) => {
      await toTop(page);
      // The swipe begins as a scroll of the list, so the drawer is the browser's to move.
      const list = page.locator('.overflow-y-auto');
      test.skip(!(await list.evaluate((el) => (el.scrollTop = 60) && el.scrollTop > 0)), 'It all fits');
      const { speed, held, released } = await drag(page, [0, 160], { from: '.overflow-y-auto', slop: 0 });
      expect(Math.abs(speed! - 0.8)).toBeLessThan(0.4);
      expect(released - held).toBeGreaterThanOrEqual(-1);
    });

    test('nothing cuts into the top of it until it’s at rest', async ({ page }) => {
      await page.addInitScript(() => {
        const supports = CSS.supports.bind(CSS);
        CSS.supports = (property: string, value?: string) =>
          property === '-webkit-touch-callout: none' ||
          (value === undefined ? supports(property) : supports(property, value));
      });
      await page.reload();
      await openDrawer(page);
      const content = page.getByTestId('content');
      const clip = () => content.locator('..').evaluate((el) => getComputedStyle(el).clipPath);
      expect(await clip()).toMatch(/^inset/);
      await drag(page, [0, -60], { release: false });
      expect(await clip()).toBe('none');
      await drag(page, [0, -70]);
      expect(await clip()).toBe('none');
      await waitForRest(content);
      // The page above it can be tapped again.
      await expect.poll(clip).toMatch(/^inset/);
    });

    test('can be caught on its way', async ({ page }) => {
      const content = page.getByTestId('content');
      await drag(page, [0, -130]);
      const { pressed, caught, trail } = await drag(page, [0, 40], { release: false });
      expect(pressed).toBeGreaterThan(page.viewportSize()!.height - 355);
      // Within a frame's worth.
      expect(Math.abs(caught - pressed)).toBeLessThan(12);
      const end = trail.at(-1)!;
      expect(Math.abs(end.moved - end.finger)).toBeLessThan(1);
      await page.waitForTimeout(100);
      await lift(page);
      await waitForRest(content);
      const { y } = (await content.boundingBox())!;
      const { height } = page.viewportSize()!;
      expect([height - 355, height - 148].some((stop) => Math.abs(stop - y) < 1)).toBe(true);
      await expect(content.locator('..')).toHaveCSS('overflow-y', 'scroll');
      await expect(content.locator('..')).toHaveCSS('scroll-snap-type', 'y mandatory');
    });

    test('closing right after a release starts from where it’s shown', async ({ page }) => {
      const content = page.getByTestId('content');
      await drag(page, [0, -130]);
      const jump = await content.evaluate(async (el) => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        const before = el.getBoundingClientRect().top;
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        while (el.dataset.state === 'open') await new Promise(requestAnimationFrame);
        return el.getBoundingClientRect().top - before;
      });
      expect(jump).toBeGreaterThan(-60);
      await expect(content).toBeHidden();
    });
  });
});

test.describe('Native gesture boundaries', () => {
  test.beforeEach(({ browserName }) => test.skip(browserName !== 'chromium', 'Needs trusted touches'));

  test('a second finger releases a stretched drawer and the next swipe still works', async ({ page }) => {
    await page.goto('/with-scaled-background?native');
    await openDrawer(page);
    const content = page.getByTestId('content');
    const box = (await content.boundingBox())!;
    const start = { x: box.x + box.width / 2, y: box.y + 55 };
    const cdp = await touchSwipe(page, start, -180, { ms: 350, release: false });
    expect((await content.boundingBox())!.y).toBeLessThan(box.y - 10);
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [
        { ...start, y: start.y - 180, id: 0 },
        { ...start, x: start.x + 60, y: start.y - 120, id: 1 },
      ],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await expect.poll(async () => Math.abs((await content.boundingBox())!.y - box.y)).toBeLessThan(1.5);
    await touchSwipe(page, start, box.height * 0.7, { ms: 250, client: cdp });
    await expect(content).toBeHidden();
  });

  test('a canceled pull under reduced motion leaves no automatic return', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/with-scaled-background?native');
    await openDrawer(page);
    const content = page.getByTestId('content');
    const box = (await content.boundingBox())!;
    const cdp = await touchSwipe(page, { x: box.width / 2, y: box.y + 55 }, -160, { ms: 260, release: false });
    expect((await content.boundingBox())!.y).toBeLessThan(box.y - 10);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
    const host = page.locator('[data-slot="drawer-viewport"]').filter({ has: content });
    expect(
      await host.evaluate((el) =>
        el.getAnimations().some((a) => (a.effect as KeyframeEffect).getKeyframes().some((frame) => frame.transform)),
      ),
    ).toBe(false);
    expect(Math.abs((await content.boundingBox())!.y - box.y)).toBeLessThan(1.5);
  });

  test('a paused release snaps relative to the visible height, excluding the toolbar', async ({ page }) => {
    await page.goto('/with-scaled-background?native');
    await openDrawer(page);
    const content = page.getByTestId('content');
    const box = (await content.boundingBox())!;
    for (const fraction of [0.45, 0.6]) {
      const client = await touchSwipe(page, { x: box.width / 2, y: box.y + 55 }, box.height * fraction, {
        ms: 500,
        release: false,
      });
      await page.waitForTimeout(200);
      const actual = ((await content.boundingBox())!.y - box.y) / box.height;
      expect(actual).toBeGreaterThan(fraction - 0.08);
      expect(actual).toBeLessThan(fraction + 0.02);
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      if (fraction < 0.5) {
        await expect.poll(async () => Math.abs((await content.boundingBox())!.y - box.y)).toBeLessThan(1.5);
      }
    }
    await expect(content).toBeHidden();
  });

  test('a drag from the lower handle moves the sheet on a scrollable page and outside taps still work', async ({
    page,
  }) => {
    await page.goto('/playground?native&clean#snap');
    await page.waitForLoadState('networkidle');
    const button = page
      .locator('#snap div.rounded-xl')
      .filter({ hasText: 'Three snap points' })
      .last()
      .getByRole('button', { name: 'Open' });
    await button.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }));
    await button.tap();
    const sheet = page.locator('[data-vaul-drawer][data-open]').last();
    await waitForRest(sheet);
    const y = await page.evaluate(() => scrollY);
    expect(y).toBeGreaterThan(0);
    const handle = sheet.locator('[data-vaul-handle]');
    const box = (await handle.boundingBox())!;
    const start = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    expect(
      await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('[data-vaul-handle]'), start),
    ).toBe(true);
    await touchSwipe(page, start, -196, { ms: 650 });
    await expect.poll(async () => page.viewportSize()!.height - (await sheet.boundingBox())!.y).toBeCloseTo(355, 0);
    expect(Math.abs((await page.evaluate(() => scrollY)) - y)).toBeLessThanOrEqual(1);
    await button.tap();
    await expect(sheet).toBeHidden();
  });

  test('changing drivers while open rebinds both drag and release callbacks', async ({ page }) => {
    await page.goto('/callbacks?native&switch');
    await openDrawer(page);
    const content = page.getByTestId('content');
    for (const driver of ['scroll-snap', 'pointer']) {
      await page.getByTestId('switch-driver').tap();
      await expect(content).toHaveAttribute('data-driver', driver);
      await waitForRest(content);
      const box = (await content.boundingBox())!;
      const client = await touchSwipe(page, { x: box.width / 2, y: box.y + 40 }, 90, { ms: 380, release: false });
      await page.waitForTimeout(200);
      expect((await content.boundingBox())!.y - box.y).toBeGreaterThan(50);
      expect(Number(await page.getByTestId('last-drag').textContent())).toBeGreaterThan(0.05);
      await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await expect(page.getByTestId('log').getByText('release:true')).toHaveCount(driver === 'scroll-snap' ? 1 : 2);
      await waitForRest(content);
    }
  });
});

for (const refuse of [true, false]) {
  test(`controlled native release reports the committed state once (refuse=${refuse})`, async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'Needs trusted touches');
    await page.goto('/callbacks?native&refuse=' + refuse);
    const content = page.getByTestId('content');
    if (refuse) await waitForRest(content);
    else await openDrawer(page);
    const box = (await content.boundingBox())!;
    const starts = await trackDrawerSprings(content);
    await touchSwipe(page, { x: box.width / 2, y: box.y + 40 }, box.height * 0.75, { ms: 210 });
    const log = page.getByTestId('log');
    await expect(log.getByText('openChange:false:swipe')).toHaveCount(1);
    await expect(log.getByText('release:' + refuse)).toHaveCount(1);
    if (refuse) {
      await waitForRest(content);
      expect(Math.abs((await content.boundingBox())!.y - box.y)).toBeLessThan(1.5);
    } else {
      await expect(content).toBeHidden();
      expect(await starts.jsonValue()).toHaveLength(0);
    }
    await expect(log.getByText('close', { exact: true })).toHaveCount(refuse ? 0 : 1);
    await expect(log.getByText('animationEnd:false')).toHaveCount(refuse ? 0 : 1);
    if (!refuse) {
      const entries = await log.locator('li').allTextContents();
      expect(entries.indexOf('close')).toBeLessThan(entries.indexOf('animationEnd:false'));
    }
  });
}

test('the first undimmed stop of a non-dismissible native sheet is reachable', async ({ page }) => {
  test.skip(page.viewportSize()!.height < 500, 'Snap points need a taller viewport');
  await page.goto('/with-snap-points?native-locked');
  await openDrawer(page);
  const content = page.getByTestId('content');
  await expect(content).toHaveAttribute('data-driver', 'scroll-snap');
  const hits = await content.evaluate((el) => {
    const y = el.getBoundingClientRect().top;
    const inside = (at: number) => el.contains(document.elementFromPoint(60, at));
    return [inside(y + 15), inside(y - 50)];
  });
  expect(hits).toEqual([true, false]);
});

test('momentum from a slower swipe cannot hide a drawer after its owner refuses', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'Needs Chromium momentum and trusted touches');
  await page.goto('/callbacks?native&refuse=true');
  const content = page.getByTestId('content');
  await waitForRest(content);
  const box = (await content.boundingBox())!;
  // Use real timestamps. The browser continues to scroll for several frames
  // after release, including while the return spring is already running.
  const cdp = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: y === undefined ? [] : [{ x: 160, y: Math.round(y) }],
    });
  const start = box.y + 25;
  await send('touchStart', start);
  for (let step = 1; step <= 8; step++) {
    await send('touchMove', start + (box.height * step) / 10);
    await page.waitForTimeout(16);
  }
  await send('touchEnd');
  await expect(page.getByText('openChange:false:swipe')).toHaveCount(1);
  await expect(page.getByText('release:true')).toHaveCount(1);
  await waitForRest(content);
  expect((await content.boundingBox())!.y).toBeCloseTo(box.y, 0);
  await expect(content).toBeInViewport();
  await expect(page.getByTestId('input')).toBeEditable();
});

test.describe('what scrolls in an open drawer', () => {
  const open = async (page: Page, name: string) => {
    await page.goto('/native-shapes?native');
    await page.waitForLoadState('networkidle');
    await page.getByRole('button', { name, exact: true }).click();
    const drawer = page.locator('[data-vaul-drawer][data-open]');
    await expect(drawer).toHaveAttribute('data-driver', 'scroll-snap');
    await waitForRest(drawer);
    return drawer;
  };

  test('hands a pull on to the drawer at its top, and bounces at its end', async ({ page }) => {
    const drawer = await open(page, 'Scrollable');
    const chaining = (to: 'top' | 'middle' | 'end') =>
      drawer.evaluate(async (el, at) => {
        const list = Array.from(el.querySelectorAll('*')).find(
          (child) => getComputedStyle(child).overflowY === 'auto',
        )!;
        const end = list.scrollHeight - list.clientHeight;
        list.scrollTop = at === 'top' ? 0 : at === 'end' ? end : end / 2;
        // The scroll event is sent with the next frame.
        for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
        return getComputedStyle(list).overscrollBehaviorY;
      }, to);
    expect(await chaining('top')).toBe('auto');
    expect(await chaining('end')).toBe('contain');
    expect(await chaining('middle')).toBe('auto');
    expect(await chaining('end')).toBe('contain');
    expect(await chaining('top')).toBe('auto');
  });

  test('bounces at both ends in a side drawer', async ({ page, browserName }) => {
    test.skip(browserName === 'chromium', 'Blink drives side drawers from JavaScript');
    const drawer = await open(page, 'Side');
    const behavior = await drawer.getByTestId('list').evaluate((el) => getComputedStyle(el).overscrollBehaviorY);
    expect(behavior).toBe('contain');
  });
});
