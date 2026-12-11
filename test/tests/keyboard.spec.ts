import { expect, test, type Locator, type Page } from '@playwright/test';
import { waitForRest } from './helpers';

/**
 * No engine Playwright drives has an on-screen keyboard, so the visual viewport is replaced with
 * one the test shrinks, late, as Safari does: once its keyboard has finished sliding in.
 */
const KEYBOARD = 300;

test.beforeEach(async ({ page }, testInfo) => {
  test.skip(!testInfo.project.use.hasTouch || page.viewportSize()!.height < 600, 'Phones and tablets, upright');
  // Playwright's iPhones claim to be Macs, which would leave everything for iOS untested.
  if (testInfo.project.name.startsWith('iphone')) {
    await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
  }
  await page.addInitScript(() => {
    const viewport = new EventTarget() as EventTarget & Record<string, number>;
    const state = { covered: 0 };
    Object.defineProperties(viewport, {
      width: { get: () => innerWidth },
      height: { get: () => innerHeight - state.covered },
      offsetTop: { value: 0 },
      offsetLeft: { value: 0 },
      pageTop: { get: () => scrollY },
      scale: { value: 1 },
    });
    Object.defineProperty(window, 'visualViewport', { value: viewport });
    Object.assign(window, {
      keyboard: (height: number) => {
        state.covered = height;
        viewport.dispatchEvent(new Event('resize'));
      },
    });
  });
});

const keyboard = (page: Page, height: number) =>
  page.evaluate((height) => (window as unknown as { keyboard: (height: number) => void }).keyboard(height), height);

async function open(page: Page, title: string, query: string) {
  await page.goto(`/playground${query}`);
  await page.waitForLoadState('networkidle');
  const card = page.locator('div.rounded-xl').filter({ has: page.getByRole('heading', { name: title, exact: true }) });
  await card.getByRole('button').last().click();
  const content = page.locator('[data-vaul-drawer][data-open]').last();
  await waitForRest(content);
  return content;
}

const bottomOf = async (locator: Locator) => {
  const box = (await locator.boundingBox())!;
  return box.y + box.height;
};

for (const query of ['', '?native']) {
  test.describe(query || 'pointer', () => {
    test('a short drawer rises onto the keyboard and comes back down', async ({ page }) => {
      const content = await open(page, 'Input at the bottom', query);
      const height = page.viewportSize()!.height;
      const before = (await content.boundingBox())!;
      await content.locator('input').tap();
      await keyboard(page, KEYBOARD);
      // A guess may have it slightly higher, where its background still meets the keyboard.
      await expect.poll(() => bottomOf(content)).toBeLessThan(height - KEYBOARD + 1);
      await expect.poll(() => bottomOf(content)).toBeGreaterThan(height - KEYBOARD - 40);
      expect(Math.abs((await content.boundingBox())!.height - before.height)).toBeLessThan(0.5);

      await content.locator('input').evaluate((el) => (el as HTMLElement).blur());
      await keyboard(page, 0);
      await expect.poll(async () => Math.round((await content.boundingBox())!.y)).toBe(Math.round(before.y));
    });

    test('once it knows the keyboard, it moves with the tap rather than after it', async ({ page }) => {
      const content = await open(page, 'Input at the bottom', query);
      const input = content.locator('input');
      const height = page.viewportSize()!.height;
      await input.tap();
      await keyboard(page, KEYBOARD);
      await input.evaluate((el) => (el as HTMLElement).blur());
      await keyboard(page, 0);
      await expect.poll(async () => Math.round(await bottomOf(content))).toBe(height);
      await input.tap();
      // Safari hasn't said a word about the keyboard yet.
      await expect.poll(async () => Math.round(await bottomOf(content)), { timeout: 900 }).toBe(height - KEYBOARD);
      await keyboard(page, KEYBOARD);
      // A different height, like another keyboard's, is followed.
      await keyboard(page, KEYBOARD + 40);
      await expect.poll(async () => Math.round(await bottomOf(content))).toBe(height - KEYBOARD - 40);
    });

    test('without a keyboard after all, it goes back down', async ({ page }) => {
      const content = await open(page, 'Input at the bottom', query);
      const input = content.locator('input');
      const height = page.viewportSize()!.height;
      await input.tap();
      await keyboard(page, KEYBOARD);
      await input.evaluate((el) => (el as HTMLElement).blur());
      await keyboard(page, 0);
      await expect.poll(async () => Math.round(await bottomOf(content))).toBe(height);
      await input.tap();
      await page.waitForTimeout(2500);
      expect(Math.round(await bottomOf(content))).toBe(height);
    });

    test('a tall form stays put and scrolls each field clear of the keyboard', async ({ page }) => {
      const content = await open(page, 'A full form', query);
      const before = (await content.boundingBox())!;
      const visible = page.viewportSize()!.height - KEYBOARD;
      // Without the date field: Playwright's WebKit fires no focus events on one focused by script.
      const fields = content.locator('input:not([type="date"]), textarea, [contenteditable]');
      await fields.first().tap();
      await keyboard(page, KEYBOARD);
      for (const field of await fields.all()) {
        await field.focus();
        await expect.poll(() => bottomOf(field)).toBeLessThan(visible);
        expect((await field.boundingBox())!.y).toBeGreaterThan(before.y);
        const now = (await content.boundingBox())!;
        expect(Math.abs(now.height - before.height)).toBeLessThan(1);
        expect(Math.abs(now.y - before.y)).toBeLessThan(1);
      }
      // Closing the keyboard moves nothing, the drawer nor what's scrolled in it.
      await page.waitForTimeout(700);
      const last = (await fields.last().boundingBox())!;
      await fields.last().evaluate((el) => (el as HTMLElement).blur());
      await keyboard(page, 0);
      await page.waitForTimeout(900);
      const after = (await content.boundingBox())!;
      expect(Math.abs(after.y - before.y)).toBeLessThan(1);
      expect(Math.abs(after.height - before.height)).toBeLessThan(1);
      expect(Math.abs((await fields.last().boundingBox())!.y - last.y)).toBeLessThan(1);
      // The room made to scroll is let go of as it's scrolled out of.
      await fields.last().evaluate((el) => {
        let area = el.parentElement!;
        while (!/auto|scroll/.test(getComputedStyle(area).overflowY)) area = area.parentElement!;
        area.scrollTop = 0;
      });
      await expect
        .poll(() => content.evaluate((el) => el.querySelectorAll('[style*="padding-bottom"]').length))
        .toBe(0);
    });

    test('never rises past the top of the screen, however tall the keyboard', async ({ page }) => {
      const height = page.viewportSize()!.height;
      for (const title of ['Input at the bottom', 'A full form']) {
        const content = await open(page, title, query);
        await content.locator('input').first().tap();
        await keyboard(page, height - 120);
        await page.waitForTimeout(900);
        expect((await content.boundingBox())!.y, title).toBeGreaterThan(20);
      }
    });

    test('a drawer taller than the screen is capped to it', async ({ page }) => {
      const content = await open(page, 'Input at the bottom', query);
      await content.evaluate((el) => (el.style.height = '150vh'));
      const height = page.viewportSize()!.height;
      await expect.poll(async () => (await content.boundingBox())!.height).toBeLessThanOrEqual(height + 1);
      expect((await content.boundingBox())!.y).toBeGreaterThanOrEqual(-1);
    });

    test('moves once, with the tap, and not again as the keyboard reports in', async ({ page }) => {
      const content = await open(page, 'Input at the bottom', query);
      // The only keyboard whose height there's a good guess for.
      test.skip(!(await page.evaluate(() => /iPhone/.test(navigator.platform))), 'iPhones');
      const rest = (await content.boundingBox())!.y;
      await content.evaluate((el) => {
        const frames: number[] = [];
        Object.assign(window, { frames });
        const record = () => {
          frames.push(el.getBoundingClientRect().y);
          requestAnimationFrame(record);
        };
        record();
      });
      await content.locator('input').tap();
      await page.waitForTimeout(500);
      const risen = (await content.boundingBox())!.y;
      expect(risen).toBeLessThan(rest - 150);
      await keyboard(page, Math.round(rest - risen) - 20);
      await page.waitForTimeout(500);
      const frames = await page.evaluate(() => (window as unknown as { frames: number[] }).frames);
      for (let i = 1; i < frames.length; i++) expect(frames[i]).toBeLessThanOrEqual(frames[i - 1]! + 0.5);
      expect(frames.at(-1)).toBeCloseTo(risen, 0);
    });

    test('scrolls to a field in one go', async ({ page }) => {
      const content = await open(page, 'A full form', query);
      const field = content.locator('textarea').first();
      await content.locator('input').first().tap();
      await keyboard(page, KEYBOARD);
      await page.waitForTimeout(800);
      const area = await field.evaluateHandle((el) => {
        let area = el.parentElement!;
        while (!/auto|scroll/.test(getComputedStyle(area).overflowY)) area = area.parentElement!;
        const tops: number[] = [];
        Object.assign(window, { tops });
        area.addEventListener('scroll', () => tops.push(area.scrollTop));
        return area;
      });
      await field.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      await page.waitForTimeout(120);
      // The keyboard changes as the scroll is under way, as it does between kinds of fields.
      await keyboard(page, KEYBOARD - 20);
      await page.waitForTimeout(1500);
      const tops = await page.evaluate(() => (window as unknown as { tops: number[] }).tops);
      for (let i = 1; i < tops.length; i++) expect(tops[i]).toBeGreaterThanOrEqual(tops[i - 1]! - 1);
      expect(await area.evaluate((el) => el.scrollTop)).toBeGreaterThanOrEqual(0);
      expect(await bottomOf(field)).toBeLessThan(page.viewportSize()!.height - KEYBOARD + 20);
    });

    test('a drawer without anything to scroll rises and stays up', async ({ page }) => {
      const content = await open(page, 'Input at the bottom', query);
      await content.evaluate((el) => {
        const area = el.querySelector('.overflow-y-auto') as HTMLElement;
        area.style.overflow = 'visible';
        el.style.height = '520px';
        el.querySelector('input')!.style.marginTop = '180px';
      });
      await page.waitForTimeout(400);
      await content.locator('input').tap();
      await keyboard(page, KEYBOARD);
      const tops: number[] = [];
      for (let i = 0; i < 10; i++) {
        await page.waitForTimeout(150);
        tops.push((await content.boundingBox())!.y);
      }
      // Wherever it has settled halfway in is where it stays.
      expect(Math.max(...tops.slice(4)) - Math.min(...tops.slice(4))).toBeLessThan(1);
      expect(await bottomOf(content.locator('input'))).toBeLessThan(page.viewportSize()!.height - KEYBOARD);
    });

    test('a later, larger keyboard does not send a tall drawer up', async ({ page }) => {
      const content = await open(page, 'A full form', query);
      const before = (await content.boundingBox())!.y;
      await content.locator('input').first().tap();
      await keyboard(page, KEYBOARD - 40);
      await page.waitForTimeout(500);
      await keyboard(page, KEYBOARD + 20);
      await page.waitForTimeout(700);
      expect(Math.abs((await content.boundingBox())!.y - before)).toBeLessThan(1);
    });

    test('closing it with the keyboard open brings it down smoothly', async ({ page }) => {
      const content = await open(page, 'Input at the bottom', query);
      await content.locator('input').tap();
      await keyboard(page, KEYBOARD);
      await page.waitForTimeout(900);
      const steps = await content.evaluate(
        (el) =>
          new Promise<number[]>((resolve) => {
            const steps: number[] = [];
            const started = performance.now();
            let last = el.getBoundingClientRect().y;
            let then = started;
            const record = (now: number) => {
              if (!el.isConnected || now - started > 800) return resolve(steps);
              const y = el.getBoundingClientRect().y;
              // Per 60Hz frame, as a busy machine skips some.
              steps.push((y - last) / Math.max(1, (now - then) / 16.7));
              last = y;
              then = now;
              requestAnimationFrame(record);
            };
            requestAnimationFrame(record);
            el.ownerDocument.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
            el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
          }),
      );
      expect(steps.length).toBeGreaterThan(5);
      expect(Math.max(...steps), steps.map(Math.round).join()).toBeLessThan(150);
      await expect(page.locator('[data-vaul-drawer][data-open]')).toHaveCount(0);
    });

    test('a field tapped as the drawer opens stays under the finger', async ({ page }) => {
      await page.goto(`/playground${query}`);
      await page.waitForLoadState('networkidle');
      const card = page
        .locator('div.rounded-xl')
        .filter({ has: page.getByRole('heading', { name: 'Input at the bottom', exact: true }) });
      await card.getByRole('button').last().click();
      const content = page.locator('[data-vaul-drawer][data-open]').last();
      await content.waitFor();
      await page.waitForTimeout(120);
      const moved = await content.evaluate((el) => {
        // Brings WebKit's animations up to date, so this isn't where they were a frame ago.
        el.getAnimations();
        const before = el.getBoundingClientRect().y;
        el.querySelector('input')!.dispatchEvent(new Event('touchstart', { bubbles: true }));
        return el.getBoundingClientRect().y - before;
      });
      expect(moved, 'moved').toBeLessThan(12);
      expect(moved, 'moved').toBeGreaterThan(-12);
    });

    test('scrolling away from the focused field is left alone', async ({ page }) => {
      const content = await open(page, 'A full form', query);
      const field = content.locator('textarea').first();
      await content.locator('input').first().tap();
      await keyboard(page, KEYBOARD);
      await field.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      await page.waitForTimeout(1500);
      const top = await field.evaluate(async (el) => {
        let area = el.parentElement!;
        while (!/auto|scroll/.test(getComputedStyle(area).overflowY)) area = area.parentElement!;
        area.scrollTop = 0;
        el.closest('[data-slot="drawer-viewport"]')!.dispatchEvent(new Event('scrollend'));
        window.visualViewport!.dispatchEvent(new Event('scroll'));
        await new Promise((resolve) => setTimeout(resolve, 900));
        return area.scrollTop;
      });
      expect(top).toBe(0);
    });

    test('scrolling back with the keyboard closed resizes nothing on the way', async ({ page }) => {
      const content = await open(page, 'A full form', query);
      const field = content.locator('textarea').first();
      await content.locator('input').first().tap();
      await keyboard(page, KEYBOARD);
      await field.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      await page.waitForTimeout(1500);
      await field.evaluate((el) => (el as HTMLElement).blur());
      await keyboard(page, 0);
      const heights = await field.evaluate(async (el) => {
        let area = el.parentElement!;
        while (!/auto|scroll/.test(getComputedStyle(area).overflowY)) area = area.parentElement!;
        await new Promise((resolve) => setTimeout(resolve, 900));
        const heights = new Set([area.scrollHeight]);
        while (area.scrollTop > 0) {
          area.scrollTop -= 10;
          await new Promise(requestAnimationFrame);
          heights.add(area.scrollHeight);
        }
        return heights.size;
      });
      expect(heights).toBe(1);
    });

    test('a field scrolled away from by hand is not scrolled back to', async ({ page }) => {
      const content = await open(page, 'A full form', query);
      const field = content.locator('textarea').first();
      await content.locator('input').first().tap();
      await keyboard(page, KEYBOARD);
      await field.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      await page.waitForTimeout(1500);
      await field.dispatchEvent('wheel');
      const area = await field.evaluateHandle((el) => {
        let area = el.parentElement!;
        while (!/auto|scroll/.test(getComputedStyle(area).overflowY)) area = area.parentElement!;
        area.scrollTop = 0;
        return area;
      });
      // Its suggestions come and go, which changes its height.
      await keyboard(page, KEYBOARD + 50);
      await page.waitForTimeout(900);
      expect(await area.evaluate((el) => el.scrollTop)).toBe(0);
    });

    test('a raised drawer that gets taller stays below the top of the screen', async ({ page }) => {
      const content = await open(page, 'Input at the bottom', query);
      await content.locator('input').tap();
      await keyboard(page, KEYBOARD);
      await page.waitForTimeout(900);
      await content.evaluate((el) => (el.style.height = '85%'));
      await page.waitForTimeout(900);
      expect((await content.boundingBox())!.y).toBeGreaterThan(20);
    });

    test('a form replaced after scrolling leaves nothing scrolled behind', async ({ page }) => {
      const content = await open(page, 'A full form', query);
      const field = content.locator('textarea').first();
      await content.locator('input').first().tap();
      await keyboard(page, KEYBOARD);
      await field.evaluate((el) => (el as HTMLElement).focus({ preventScroll: true }));
      await page.waitForTimeout(1500);
      const left = await content.evaluate(async (el) => {
        const field = el.querySelector('textarea')!;
        let area = field.parentElement!;
        while (!/auto|scroll/.test(getComputedStyle(area).overflowY)) area = area.parentElement!;
        area.innerHTML = '<p>Done</p>';
        await new Promise((resolve) => setTimeout(resolve, 300));
        return [area.scrollTop, area.style.paddingBottom, (el as HTMLElement).style.height];
      });
      expect(left).toEqual([0, '', '']);
    });
  });
}

test('a raised drawer dragged to a higher snap point stays below the top of the screen', async ({ page }) => {
  await page.goto('/with-snap-points');
  await page.waitForLoadState('networkidle');
  await page.getByTestId('trigger').click();
  const content = page.getByTestId('content');
  await waitForRest(content);
  await content.evaluate((el) => {
    const input = document.createElement('input');
    el.prepend(input);
  });
  await content.locator('input').first().tap();
  await keyboard(page, KEYBOARD);
  await page.waitForTimeout(900);
  // A press with a finger, unlike one with a mouse, leaves the focus be.
  await page.evaluate(() => addEventListener('mousedown', (event) => event.preventDefault(), true));
  const start = (await content.boundingBox())!;
  const x = start.x + start.width / 2;
  await page.mouse.move(x, start.y + 60);
  await page.mouse.down();
  await page.mouse.move(x, start.y - 100, { steps: 8 });
  await page.mouse.move(x, start.y - 500, { steps: 8 });
  await page.mouse.up();
  await page.waitForTimeout(1200);
  const end = (await content.boundingBox())!;
  expect(end.y).toBeLessThan(start.y - 50);
  expect(end.y).toBeGreaterThan(-1);
  // Dragged back down, it's above the keyboard again.
  await page.mouse.move(x, end.y + 60);
  await page.mouse.down();
  await page.mouse.move(x, end.y + 200, { steps: 10 });
  await page.mouse.move(x, end.y + page.viewportSize()!.height * 0.55, { steps: 10 });
  await page.waitForTimeout(150);
  await page.mouse.up();
  await page.waitForTimeout(1200);
  const back = (await content.boundingBox())!;
  expect(await content.evaluate((el) => el.parentElement!.style.translate)).not.toBe('');
  expect(back.y).toBeLessThan(page.viewportSize()!.height - KEYBOARD);
});
