import { expect, test, type Locator, type Page } from '@playwright/test';
import { swipe, waitForRest } from '../../packages/conformance/src/gestures';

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
    const state = { visibleHeight: 0 };
    Object.defineProperties(viewport, {
      width: { get: () => innerWidth },
      height: { configurable: true, get: () => state.visibleHeight || innerHeight },
      offsetTop: { value: 0 },
      offsetLeft: { value: 0 },
      pageTop: { get: () => scrollY },
      scale: { value: 1 },
    });
    Object.defineProperty(window, 'visualViewport', { value: viewport });
    Object.assign(window, {
      keyboard: (height: number) => {
        state.visibleHeight = height ? innerHeight - height : 0;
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

test.describe('form interruptions', () => {
  test('a drag interrupts the textarea reveal without moving the drawer', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    const field = content.locator('textarea').first();
    const before = (await content.boundingBox())!;
    await swipe(page, field, { pointer: 'touch', dy: -45, duration: 150 });
    await expect(field).not.toBeFocused();
    expect(await field.evaluate((node) => node.focus === HTMLElement.prototype.focus)).toBe(true);
    await content.locator('input').first().tap();
    const obscured = page.viewportSize()!.height - (await bottomOf(field)) + 120;
    await keyboard(page, Math.max(KEYBOARD, Math.ceil(obscured)));
    await field.evaluate((node) => (node as HTMLElement).focus({ preventScroll: true }));
    const movement = await field.evaluate(async (node) => {
      const area = node.closest('form')!.parentElement!;
      const frame = () => new Promise(requestAnimationFrame);
      for (let count = 0; count < 60 && area.scrollTop < 2; count++) await frame();
      const start = area.scrollTop;
      const move = new Event('touchmove', { bubbles: true });
      Object.defineProperty(move, 'touches', { value: [{ clientX: 120, clientY: 210 }] });
      area.dispatchEvent(move);
      const samples = [];
      for (let count = 0; count < 30; count++) {
        await frame();
        samples.push(area.scrollTop);
      }
      return { start, drift: Math.max(...samples.map((value) => Math.abs(value - start))) };
    });
    expect(movement.start).toBeGreaterThan(0);
    expect(movement.drift).toBeLessThan(2);
    expect(Math.abs((await content.boundingBox())!.y - before.y)).toBeLessThan(1);
  });

  test('reduced motion overrides smooth scrolling inside a nested editor', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const content = await open(page, 'A full form', '?native');
    await content.locator('input').first().tap();
    await keyboard(page, KEYBOARD);
    const positions = await content.locator('form').evaluate(async (form) => {
      const pane = document.createElement('div');
      pane.style.cssText = 'height:160px;overflow:auto;scroll-behavior:smooth;flex:none';
      const editor = form.querySelector<HTMLElement>('[contenteditable]')!;
      editor.style.marginTop = '400px';
      pane.append(editor);
      form.prepend(pane);
      editor.focus({ preventScroll: true });
      const samples = [];
      for (let count = 0; count < 20; count++) {
        await new Promise(requestAnimationFrame);
        samples.push(pane.scrollTop);
      }
      return samples;
    });
    expect(positions[positions.length - 1]).toBeGreaterThan(200);
    expect(Math.max(...positions) - Math.min(...positions)).toBeLessThan(1);
  });
});

test.describe('Safari focus', () => {
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'iphone'));

  test('a landscape editor shows its first lines without shifting the drawer on blur', async ({ page }) => {
    await page.setViewportSize({ width: 734, height: 343 });
    const content = await open(page, 'A full form', '?native');
    const before = (await content.boundingBox())!;
    const bio = content.locator('textarea').first();
    await bio.evaluate((node) => (node as HTMLElement).focus({ preventScroll: true }));
    await keyboard(page, 155);
    await page.waitForTimeout(1000);
    const field = (await bio.boundingBox())!;
    const area = (await bio.locator('xpath=ancestor::form/..').boundingBox())!;
    expect(field.y).toBeGreaterThanOrEqual(area.y - 1);
    expect(field.y).toBeLessThan(area.y + 2);
    expect(Math.abs((await content.boundingBox())!.y - before.y)).toBeLessThan(1);
    await bio.blur();
    await keyboard(page, 0);
    await page.waitForTimeout(650);
    expect(Math.abs((await bio.boundingBox())!.y - field.y)).toBeLessThan(1);
  });

  test('turning the phone with the keyboard open lays the form out again', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    const bio = content.locator('textarea').first();
    const area = bio.locator('xpath=ancestor::form/..');
    await bio.tap();
    await keyboard(page, 331);
    await expect.poll(() => bottomOf(bio)).toBeLessThan(page.viewportSize()!.height - 331);
    await page.setViewportSize({ width: 780, height: 390 });
    await keyboard(page, 190);
    // It fits the shorter drawer, with the field in view.
    await expect.poll(async () => (await area.boundingBox())!.height).toBeLessThan(351);
    await expect.poll(async () => (await bio.boundingBox())!.y).toBeLessThan(200);
    await bio.blur();
    await keyboard(page, 0);
    await page.waitForTimeout(750);
    await area.evaluate((node) => node.scrollTo({ top: node.scrollHeight, behavior: 'instant' }));
    await expect.poll(() => bottomOf(area.locator('button').last())).toBeLessThanOrEqual(390);
  });

  test('blur cancels a pending lift before hardware focus returns', async ({ page }) => {
    const content = await open(page, 'Input at the bottom', '?native');
    const field = content.locator('input');
    const bottom = await bottomOf(content);
    await field.tap();
    await page.waitForTimeout(70);
    await field.blur();
    await page.waitForTimeout(350);
    await page.keyboard.press('Tab');
    await field.focus();
    await expect(field).toBeFocused();
    await page.waitForTimeout(350);
    expect(Math.abs((await bottomOf(content)) - bottom)).toBeLessThan(1);
    await field.blur();
    await field.tap();
    await expect.poll(() => bottomOf(content)).toBeLessThan(bottom - 100);
  });

  test('a label switches fields and a caret tap does not refocus', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    const name = content.locator('input').first();
    const email = content.locator('input[type=email]');
    await content.getByText('Name', { exact: true }).tap();
    await expect(name).toBeFocused();
    await page.waitForTimeout(300);
    await keyboard(page, KEYBOARD);
    await content.getByText('Email', { exact: true }).tap();
    await expect(email).toBeFocused();
    await email.fill('example@test.com');
    const events = await email.evaluateHandle((node) => {
      const observed: string[] = [];
      for (const type of ['focus', 'blur', 'touchend']) {
        node.addEventListener(type, (event) => observed.push(event.defaultPrevented ? 'prevented' : type));
      }
      return observed;
    });
    await email.tap({ position: { x: 30, y: 18 } });
    expect(await events.jsonValue()).toEqual(['touchend']);
    await expect(email).toBeFocused();
  });

  test('Previous interrupts a reveal without scrolling past a visible field', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    const name = content.locator('input').first();
    const bio = content.locator('textarea').first();
    await name.tap();
    await page.waitForTimeout(300);
    await keyboard(page, KEYBOARD);
    await bio.evaluate((node) => (node as HTMLElement).focus({ preventScroll: true }));
    const area = bio.locator('xpath=ancestor::form/..');
    await expect.poll(() => area.evaluate((node) => node.scrollTop), { intervals: [16] }).toBeGreaterThan(1);
    await name.evaluate((node) => (node as HTMLElement).focus({ preventScroll: true }));
    await page.waitForTimeout(850);
    await expect(name).toBeFocused();
    expect(await area.evaluate((node) => node.scrollTop)).toBeLessThan(2);
  });

  test('a late keyboard correction leaves a clear field alone', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    const bio = content.locator('textarea').first();
    await bio.tap();
    await page.waitForTimeout(950);
    const position = await bottomOf(bio);
    await keyboard(page, Math.round(page.viewportSize()!.height - position - 32));
    await page.waitForTimeout(900);
    expect(Math.abs((await bottomOf(bio)) - position)).toBeLessThan(1);
  });
});

test.describe('Chrome on iPhone', () => {
  test.use({
    viewport: { width: 402, height: 690 },
    userAgent: 'Mozilla/5.0 (iPhone) AppleWebKit/605.1.15 CriOS/158.0 Mobile/15E148 Safari/604.1',
  });
  test.beforeEach(({}, info) => test.skip(info.project.name !== 'iphone'));

  test('the short drawer keeps its native snap range and dimming as Chrome resizes', async ({ page }) => {
    const content = await open(page, 'Input at the bottom', '?native');
    const host = content.locator('..');
    const overlay = page.locator('[data-vaul-overlay][data-open]').last();
    const opacity = await overlay.evaluate((node) => getComputedStyle(node).opacity);
    const initial = await host.evaluate((node) => node.scrollTop);
    const changes = await host.evaluateHandle((node) => {
      const state = { markers: 0, measurements: 0 };
      new MutationObserver((records) => {
        for (const record of records) {
          record.addedNodes.forEach((element) => {
            if (element instanceof HTMLElement && element.style.scrollSnapAlign) state.markers++;
            if (element instanceof HTMLElement && element.hasAttribute('data-vaul-measuring')) state.measurements++;
          });
        }
      }).observe(node, { childList: true });
      return state;
    });
    const field = content.locator('input');
    await field.tap();
    await keyboard(page, 331);
    for (const height of [534, 435, 359, 517, 556, 589, 649, 690]) {
      await page.setViewportSize({ width: 402, height });
      await keyboard(page, height === 534 || height === 435 ? height - 359 : 0);
      if (height === 649) {
        await page.waitForTimeout(120);
        await expect(field).toBeFocused();
      }
      await page.evaluate(() => new Promise(requestAnimationFrame));
      expect(Math.abs((await bottomOf(content)) - height)).toBeLessThan(2);
      expect(await host.evaluate((node) => node.scrollTop)).toBe(initial);
      // Within UI SDK's sampling of its dimming curve, once the drawer's scroll range ends at open.
      expect(Number(await overlay.evaluate((node) => getComputedStyle(node).opacity))).toBeCloseTo(Number(opacity), 1);
    }
    expect(await changes.jsonValue()).toEqual({ markers: 0, measurements: 0 });
    await field.blur();
    await expect.poll(() => host.evaluate((node) => node.style.height)).toBe('auto');
  });

  test('a transient keyboard dismissal keeps focus and a changed toolbar releases the dock after blur', async ({
    page,
  }) => {
    const content = await open(page, 'Input at the bottom', '?native');
    const field = content.locator('input');
    const host = content.locator('..');
    await field.tap();
    await page.evaluate(() => {
      const resize = (window as unknown as { keyboard: (height: number) => void }).keyboard;
      resize(331);
      resize(0);
      resize(331);
    });
    await page.waitForTimeout(150);
    await expect(field).toBeFocused();
    await page.setViewportSize({ width: 402, height: 359 });
    await keyboard(page, 0);
    await field.blur();
    await page.setViewportSize({ width: 402, height: 666 });
    await keyboard(page, 0);
    await expect.poll(() => host.evaluate((node) => node.style.height)).toBe('auto');
    await expect.poll(async () => Math.round(await bottomOf(content))).toBe(666);
  });

  test('reopening the short drawer keyboard preserves trusted taps even when the first tap only focuses', async ({
    page,
  }) => {
    const content = await open(page, 'Input at the bottom', '?native');
    const field = content.locator('input');
    await field.tap();
    await keyboard(page, 331);
    await page.setViewportSize({ width: 402, height: 359 });
    await keyboard(page, 0);
    await page.setViewportSize({ width: 402, height: 690 });
    await keyboard(page, 0);
    await expect(content).toBeFocused();
    const taps = await field.evaluateHandle((node) => {
      const events: string[] = [];
      node.addEventListener('touchend', (event) => events.push(event.defaultPrevented ? 'cancelled' : 'tap'));
      node.addEventListener('click', (event) => events.push(event.isTrusted ? 'native' : 'synthetic'));
      node.addEventListener('blur', () => events.push('blur'));
      return events;
    });
    await field.tap();
    await expect(field).toBeFocused();
    await page.waitForTimeout(380);
    await field.tap();
    await expect(field).toBeFocused();
    await keyboard(page, 331);
    await field.tap();
    await expect.poll(() => taps.jsonValue()).toEqual(['tap', 'native', 'tap', 'native', 'tap', 'native']);
  });

  test('a tap retargeted from the wrapper to an input gets the same focus protection', async ({ page }) => {
    const content = await open(page, 'Input at the bottom', '?native');
    const field = content.locator('input');
    await field.tap();
    await keyboard(page, 331);
    await page.setViewportSize({ width: 402, height: 359 });
    await keyboard(page, 0);
    await page.setViewportSize({ width: 402, height: 690 });
    await keyboard(page, 0);
    await expect(content).toBeFocused();
    const result = await field.evaluate((node) => {
      const initial = node.getBoundingClientRect().bottom;
      let during = 0;
      node.addEventListener(
        'focus',
        () => {
          during = node.getBoundingClientRect().bottom;
        },
        { once: true },
      );
      window.dispatchEvent(new FocusEvent('focus'));
      (node as HTMLInputElement).focus();
      return { initial, during, after: node.getBoundingClientRect().bottom };
    });
    expect(result.initial).toBeGreaterThan(600);
    expect(result.during).toBeLessThan(359);
    expect(result.after).toBe(result.initial);
    await expect(field).toBeFocused();
  });

  test('Chrome regaining window focus after focusin measures the field above the keyboard', async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 780 });
    const content = await open(page, 'Input at the bottom', '?native');
    const field = content.locator('input');
    await field.tap();
    await keyboard(page, 399);
    await page.setViewportSize({ width: 402, height: 381 });
    await keyboard(page, 0);
    await page.setViewportSize({ width: 402, height: 780 });
    await keyboard(page, 0);
    await expect(content).toBeFocused();
    await field.tap();
    await page.waitForTimeout(20);
    const measured = await field.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      const hit = () => document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === node;
      const before = hit();
      let bottom = 0;
      node.addEventListener(
        'focus',
        () => {
          bottom = node.getBoundingClientRect().bottom;
        },
        { once: true },
      );
      window.dispatchEvent(new FocusEvent('focus'));
      node.dispatchEvent(new FocusEvent('focus'));
      return { before, bottom, hit: hit() };
    });
    expect(measured.before).toBe(true);
    expect(measured.bottom).toBeGreaterThan(0);
    expect(measured.bottom).toBeLessThan(381);
    expect(measured.hit).toBe(true);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    await expect(field).toBeFocused();
    expect(await bottomOf(field)).toBeGreaterThan(700);
    await expect(field).toHaveCSS('opacity', '1');
    // The phone trace also has a retry with no keyboard report after window focus.
    const refocus = await field.evaluateHandle((node) => {
      const events: string[] = [];
      node.addEventListener('focus', () =>
        events.push(node.getBoundingClientRect().bottom < 381 ? 'protected' : 'exposed'),
      );
      node.addEventListener('click', (event) => events.push(event.isTrusted ? 'native' : 'synthetic'));
      return events;
    });
    await field.tap();
    await keyboard(page, 399);
    await field.tap();
    expect(await refocus.jsonValue()).toEqual(['protected', 'native', 'native']);
    await field.pressSequentially('hello');
    await expect(field).toHaveValue('hello');
  });

  test('Chrome resuming on a tap protects the field through mousedown without a second blur', async ({ page }) => {
    const content = await open(page, 'Input at the bottom', '?native');
    const field = content.locator('input');
    await field.tap();
    const result = await field.evaluate((node: HTMLElement) => {
      let blurs = 0;
      node.addEventListener('blur', () => blurs++);
      window.dispatchEvent(new FocusEvent('focus'));
      node.dispatchEvent(new FocusEvent('focus'));
      const mouseDown = () => node.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      const resumed = mouseDown();
      const caret = mouseDown();
      return { resumed, caret, blurs, visible: getComputedStyle(node).opacity };
    });
    expect(result).toEqual({ resumed: false, caret: true, blurs: 0, visible: '1' });
    await expect(field).toBeFocused();
  });

  test('an inactive Chrome tab keeps the native textarea tap and the long form in place', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    const field = content.locator('textarea').first();
    const top = (await content.boundingBox())!.y;
    const clicks = await field.evaluateHandle((node) => {
      Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
      const trusted: boolean[] = [];
      node.addEventListener('click', (event) => trusted.push(event.isTrusted));
      return trusted;
    });
    await field.tap();
    await expect(field).toBeFocused();
    expect(await clicks.jsonValue()).toEqual([true]);
    const hit = await field.evaluate((node) => {
      Reflect.deleteProperty(document, 'hasFocus');
      const rect = node.getBoundingClientRect();
      window.dispatchEvent(new FocusEvent('focus'));
      node.dispatchEvent(new FocusEvent('focus'));
      return document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === node;
    });
    expect(hit).toBe(true);
    await keyboard(page, 331);
    await expect.poll(() => bottomOf(field)).toBeLessThan(359);
    expect((await content.boundingBox())!.y).toBeCloseTo(top, 0);
  });

  test('one trusted tap switches fields after Chrome hides the keyboard without blurring', async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 780 });
    const content = await open(page, 'A full form', '?native');
    const amount = content.locator('input[type="number"]');
    const password = content.locator('input[type="password"]');
    const bio = content.locator('textarea').first();
    await amount.tap();
    await keyboard(page, 373);
    await expect.poll(() => bottomOf(amount)).toBeLessThan(407);
    const taps = await content.evaluateHandle((node) => {
      Object.defineProperty(document, 'hasFocus', { configurable: true, value: () => false });
      const events: boolean[] = [];
      node.addEventListener('click', (event) => events.push(event.isTrusted));
      return events;
    });
    let old = amount;
    for (const field of [password, bio]) {
      await keyboard(page, 0);
      await page.waitForTimeout(140);
      await expect(old).toBeFocused();
      await field.tap();
      await expect(field).toBeFocused();
      await keyboard(page, 399);
      await expect.poll(() => bottomOf(field)).toBeLessThan(381);
      old = field;
    }
    expect(await taps.jsonValue()).toEqual([true, true]);
  });

  test('Chrome measures the field above the keyboard on every open and restores it before paint', async ({ page }) => {
    const content = await open(page, 'Input at the bottom', '?native');
    const field = content.locator('input');
    const focusBoxes = await field.evaluateHandle((node) => {
      const boxes: number[] = [];
      node.addEventListener('focus', () => boxes.push(node.getBoundingClientRect().bottom));
      return boxes;
    });
    const events = await field.evaluateHandle((node) => {
      const events: string[] = [];
      for (const type of ['focus', 'blur']) node.addEventListener(type, () => events.push(type));
      return events;
    });
    const resize = async (height: number) => {
      await page.setViewportSize({ width: 402, height });
      await keyboard(page, 0);
    };
    for (const restored of [690, 666, 690]) {
      await field.tap();
      await expect(field).toBeFocused();
      const boxes = await focusBoxes.jsonValue();
      expect(boxes.at(-1)).toBeLessThan(359);
      expect(await bottomOf(field)).toBeGreaterThan(600);
      expect(await field.evaluate((node) => getComputedStyle(node).opacity)).toBe('1');
      await keyboard(page, 331);
      await resize(359);
      await expect.poll(async () => Math.round(await bottomOf(content))).toBe(359);
      await field.tap();
      await resize(517);
      await expect(field).toBeFocused();
      await resize(restored);
      await expect(content).toBeFocused();
      await expect.poll(async () => Math.round(await bottomOf(content))).toBe(restored);
    }
    expect(await events.jsonValue()).toEqual(['focus', 'blur', 'focus', 'blur', 'focus', 'blur']);
  });

  test('a quick reopen survives the previous form cleanup', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    const bio = content.locator('textarea').first();
    await bio.tap();
    await keyboard(page, 331);
    await expect.poll(() => bottomOf(bio)).toBeLessThan(359);
    await page.keyboard.press('Escape');
    await keyboard(page, 0);
    await expect(content).toHaveCount(0);
    const card = page.locator('div.rounded-xl').filter({ has: page.getByRole('heading', { name: 'A full form' }) });
    await card.getByRole('button').last().dispatchEvent('click');
    await expect(content).toBeVisible();
    await bio.evaluate((node) => (node as HTMLElement).focus({ preventScroll: true }));
    await keyboard(page, 331);
    await page.waitForTimeout(950);
    await expect(bio).toBeFocused();
    expect(await bottomOf(bio)).toBeLessThan(359);
    expect(Math.abs((await content.boundingBox())!.height - 621)).toBeLessThan(1);
  });

  test('rotation releases portrait measurements even with the editor scrolled', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    const bio = content.locator('textarea').first();
    const area = bio.locator('xpath=ancestor::form/..');
    await bio.tap();
    await keyboard(page, 331);
    await expect.poll(() => bottomOf(bio)).toBeLessThan(359);
    await page.setViewportSize({ width: 780, height: 390 });
    await keyboard(page, 0);
    await bio.blur();
    await page.waitForTimeout(750);
    expect(Math.abs((await content.boundingBox())!.height - 351)).toBeLessThan(1);
    await area.evaluate((node) => (node.scrollTop = 0));
    await expect.poll(() => content.evaluate((node) => node.style.height)).toBe('');
    expect(await area.evaluate((node) => node.style.paddingBottom)).toBe('');
    expect(Math.abs((await content.boundingBox())!.height - 351)).toBeLessThan(1);
  });

  test('a toolbar change between keyboard sessions does not leave a frozen form', async ({ page }) => {
    await page.setViewportSize({ width: 402, height: 780 });
    const content = await open(page, 'A full form', '?native');
    const host = content.locator('..');
    const bio = content.locator('textarea').first();
    const area = bio.locator('xpath=ancestor::form/..');
    const amount = content.locator('input[type="number"]');
    const original = await host.evaluate((node) => node.style.height);
    await amount.tap();
    await keyboard(page, 373);
    await page.waitForTimeout(70);
    await bio.evaluate((node) => (node as HTMLElement).focus({ preventScroll: true }));
    await keyboard(page, 399);
    await page.setViewportSize({ width: 402, height: 381 });
    await keyboard(page, 0);
    await expect.poll(() => bottomOf(bio)).toBeLessThan(381);
    await page.waitForTimeout(350);
    const position = await bottomOf(bio);
    for (const height of [690, 359, 690]) {
      await page.setViewportSize({ width: 402, height });
      await keyboard(page, 0);
      await page.waitForTimeout(450);
      await expect(bio).toBeFocused();
      const current = await bottomOf(bio);
      expect(Math.abs(current - position)).toBeLessThan(1);
    }
    await bio.blur();
    await area.evaluate((node) => (node.scrollTop = 0));
    await expect.poll(() => area.evaluate((node) => node.style.paddingBottom)).toBe('');
    await expect.poll(() => host.evaluate((node) => node.style.height), { timeout: 1500 }).toBe(original);
    expect(Math.round(await bottomOf(content))).toBe(690);
  });

  test('a drag before the first keyboard report takes over from focus', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    const field = content.locator('textarea').first();
    await field.tap();
    const area = field.locator('xpath=ancestor::form/..');
    await area.dispatchEvent('touchmove');
    await area.evaluate((node) => (node.scrollTop = 0));
    await keyboard(page, 331);
    await page.waitForTimeout(450);
    expect(await area.evaluate((node) => node.scrollTop)).toBe(0);
    await content.locator('input').first().focus();
    await field.evaluate((node) => (node as HTMLElement).focus({ preventScroll: true }));
    await expect.poll(() => bottomOf(field)).toBeLessThan(359);
  });

  test('a short drawer starts on the first keyboard report and hands off to layout without a second lift', async ({
    page,
  }) => {
    const content = await open(page, 'Input at the bottom', '?native');
    await content.locator('input').tap();
    await keyboard(page, 331);
    await page.evaluate(() => new Promise(requestAnimationFrame));
    expect(await content.locator('..').evaluate((host) => host.style.translate)).toContain('-331px');
    await page.waitForTimeout(70);
    expect(await bottomOf(content)).toBeLessThan(690);
    await page.setViewportSize({ width: 402, height: 359 });
    await keyboard(page, 0);
    await expect.poll(async () => Math.round(await bottomOf(content))).toBe(359);
  });

  test('a visible field stays put and lower fields keep their reading position after blur', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    const before = (await content.boundingBox())!;
    const name = content.locator('input').first();
    const initial = await bottomOf(name);
    for (const field of [
      name,
      content.locator('input[type="number"]'),
      content.locator('textarea').first(),
      content.locator('[contenteditable]'),
    ]) {
      await field.tap();
      await keyboard(page, 301);
      await expect.poll(() => bottomOf(field)).toBeLessThan(389);
      await page.waitForTimeout(350);
      const position = await bottomOf(field);
      if (field === name) expect(Math.abs(position - initial)).toBeLessThan(1);
      await field.blur();
      await keyboard(page, 0);
      // Include cleanup of temporary scroll space after the keyboard has settled.
      await page.waitForTimeout(500);
      expect(Math.abs((await bottomOf(field)) - position)).toBeLessThan(1);
      const box = (await content.boundingBox())!;
      expect(Math.abs(box.y - before.y)).toBeLessThan(1);
      expect(Math.abs(box.height - before.height)).toBeLessThan(1);
    }
  });

  test('switching to a shorter number pad does not strand the new field', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    await content.locator('input').first().tap();
    await keyboard(page, 331);
    const amount = content.locator('input[type="number"]');
    await amount.evaluate((node) => (node as HTMLElement).focus({ preventScroll: true }));
    await page.waitForTimeout(35);
    await keyboard(page, 283);
    await expect.poll(() => bottomOf(amount), { timeout: 1000 }).toBeLessThan(407);
    await keyboard(page, 0);
    await expect(amount).toBeFocused();
    const position = await bottomOf(amount);
    await page.waitForTimeout(500);
    expect(Math.abs((await bottomOf(amount)) - position)).toBeLessThan(1);
  });

  test('dismissing the keyboard mid-scroll stops the form even without blur', async ({ page }) => {
    const content = await open(page, 'A full form', '?native');
    const field = content.locator('textarea').first();
    await field.tap();
    await keyboard(page, 331);
    await page.waitForTimeout(70);
    const stopped = await field.evaluate((node) => {
      const bottom = node.getBoundingClientRect().bottom;
      (window as unknown as { keyboard: (height: number) => void }).keyboard(229);
      return bottom;
    });
    await page.waitForTimeout(140);
    await keyboard(page, 0);
    await expect(field).toBeFocused();
    expect(Math.abs((await bottomOf(field)) - stopped)).toBeLessThan(3);
  });

  for (const title of ['Input at the bottom', 'A full form']) {
    test(`${title} follows the resizing page without a second lift`, async ({ page }) => {
      const content = await open(page, title, '');
      const field = content.locator(title === 'A full form' ? 'textarea' : 'input').first();
      await field.tap();
      await page.waitForTimeout(90);
      const host = content.locator('..');
      const lift = () => host.evaluate((node) => parseFloat(getComputedStyle(node).translate.split(' ')[1]) || 0);
      expect(await lift()).toBe(0);
      for (const height of [477, 435, 400, 381, 359]) {
        await page.setViewportSize({ width: 402, height });
        await keyboard(page, height - 359);
        await page.evaluate(() => new Promise(requestAnimationFrame));
        expect(await lift()).toBe(0);
      }
      await expect.poll(() => bottomOf(field)).toBeLessThanOrEqual(359);
      expect((await field.boundingBox())!.y).toBeGreaterThan(0);
      await field.evaluate((node) => (node as HTMLElement).blur());
      await page.setViewportSize({ width: 402, height: 690 });
      await keyboard(page, 0);
      await expect.poll(async () => Math.round(await bottomOf(content))).toBe(690);
    });
  }

  for (const query of ['', '?native']) {
    test(`a long drawer keeps its frame and reading position ${query}`, async ({ page }) => {
      await page.setViewportSize({ width: 402, height: 780 });
      const content = await open(page, 'A full form', query);
      const field = content.locator('textarea').first();
      const before = (await content.boundingBox())!;
      await field.tap();
      await page.evaluate(() => {
        Object.defineProperty(visualViewport, 'height', { configurable: true, value: 381 });
        visualViewport!.dispatchEvent(new Event('resize'));
      });
      for (const height of [763, 714, 656, 551, 409, 381]) {
        await page.setViewportSize({ width: 402, height });
        await page.evaluate(() => new Promise(requestAnimationFrame));
        const box = (await content.boundingBox())!;
        expect(Math.abs(box.y - before.y)).toBeLessThan(1);
        expect(Math.abs(box.height - before.height)).toBeLessThan(1);
      }
      await page.waitForTimeout(300);
      const position = await bottomOf(field);
      expect(position).toBeLessThan(381);
      await page.waitForTimeout(500);
      expect(Math.abs((await bottomOf(field)) - position)).toBeLessThan(1);
      await field.blur();
      for (const height of [461, 634, 717, 780]) {
        await page.setViewportSize({ width: 402, height });
        await page.evaluate((height) => {
          Object.defineProperty(visualViewport, 'height', { configurable: true, value: height });
          visualViewport!.dispatchEvent(new Event('resize'));
        }, height);
        expect(Math.abs((await bottomOf(field)) - position)).toBeLessThan(1);
      }
      await page.waitForTimeout(700);
      expect(Math.abs((await bottomOf(field)) - position)).toBeLessThan(1);
    });
  }
});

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

    test('reopening on the way down from the keyboard keeps the drawer in view', async ({ page }, testInfo) => {
      test.skip(!testInfo.project.name.startsWith('iphone'), 'iOS lowers the drawer and closes it in one motion');
      const content = await open(page, 'Input at the bottom', query);
      const rest = (await content.boundingBox())!.y;
      await content.locator('input').tap();
      await keyboard(page, KEYBOARD);
      await expect.poll(() => bottomOf(content)).toBeLessThan(page.viewportSize()!.height - KEYBOARD + 1);
      await waitForRest(content);
      const trigger = page
        .locator('div.rounded-xl')
        .filter({
          has: page.getByRole('heading', { name: 'Input at the bottom', exact: true, includeHidden: true }),
        })
        .locator('button')
        .last();
      const jump = await trigger.evaluate(async (button: HTMLElement) => {
        const el = document.querySelector<HTMLElement>('[data-vaul-drawer][data-open]')!;
        el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
        await new Promise(requestAnimationFrame);
        (window as any).keyboard(0);
        await new Promise((resolve) => setTimeout(resolve, 75));
        const before = el.getBoundingClientRect().top;
        button.click();
        await new Promise(requestAnimationFrame);
        return el.getBoundingClientRect().top - before;
      });
      expect(Math.abs(jump)).toBeLessThan(110);
      await waitForRest(content);
      await expect.poll(async () => Math.abs((await content.boundingBox())!.y - rest)).toBeLessThan(2);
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

test('native snap changes keep the focused input visible in both directions', async ({ page }) => {
  await page.goto('/with-snap-points?native-snaps');
  await page.waitForLoadState('networkidle');
  await page.getByTestId('trigger').click();
  const content = page.getByTestId('content');
  await waitForRest(content);
  await expect(content).toHaveAttribute('data-driver', 'scroll-snap');
  await content.evaluate((node) => node.prepend(document.createElement('input')));
  const field = content.locator('input').first();
  const host = content.locator('..');
  const initial = await host.evaluate((node) => node.scrollTop);
  await field.tap();
  await keyboard(page, KEYBOARD);
  const visible = page.viewportSize()!.height - KEYBOARD;
  await expect.poll(() => bottomOf(field)).toBeLessThan(visible);
  for (const index of [2, 0]) {
    await host.evaluate((node, top) => (node.scrollTop = top), index ? 10000 : initial);
    await expect(page.getByTestId('active-snap-index')).toHaveText(String(index));
    await waitForRest(content);
    await expect(field).toBeFocused();
    await expect.poll(() => bottomOf(field)).toBeLessThan(visible);
    expect((await content.boundingBox())!.y).toBeGreaterThan(-1);
  }
});

test('a nested drawer reveals a covered footer field without moving its parent', async ({ page }) => {
  await page.goto('/nested-drawers?native');
  await page.waitForLoadState('networkidle');
  await page.getByTestId('trigger').click();
  const parent = page.getByTestId('content');
  await waitForRest(parent);
  const before = (await parent.boundingBox())!;
  await page.getByTestId('nested-trigger').click();
  const child = page.getByTestId('nested-content');
  await waitForRest(child);
  await child.evaluate((node) => {
    const footer = node.lastElementChild as HTMLElement;
    footer.style.cssText = 'overflow-y:auto;min-height:0';
    footer.append(document.createElement('textarea'));
  });
  const field = child.locator('textarea').last();
  const footer = field.locator('..');
  const height = (await footer.boundingBox())!.height;
  await field.evaluate((node) => (node as HTMLElement).focus({ preventScroll: true }));
  await keyboard(page, KEYBOARD);
  await expect.poll(() => bottomOf(field)).toBeLessThan(page.viewportSize()!.height - KEYBOARD);
  await page.waitForTimeout(750);
  expect(Math.abs((await footer.boundingBox())!.height - height)).toBeLessThan(1);
  const position = await bottomOf(field);
  expect(position).toBeLessThan(page.viewportSize()!.height - KEYBOARD);
  expect(await parent.evaluate((node) => node.parentElement!.style.translate)).toBe('');
  await field.blur();
  await keyboard(page, 0);
  await page.waitForTimeout(550);
  expect(Math.abs((await bottomOf(field)) - position)).toBeLessThan(1);
  await page.getByTestId('nested-close').click();
  await expect(child).toBeHidden();
  await waitForRest(parent);
  expect(Math.abs((await parent.boundingBox())!.y - before.y)).toBeLessThan(1);
});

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

test('outside tap after blur keeps the native exit mounted when its clock is a frame behind', async ({ page }) => {
  const content = await open(page, 'Input at the bottom', '?native&clean');
  await expect(content).toHaveAttribute('data-driver', 'scroll-snap');
  const field = content.locator('input');
  await field.tap();
  await keyboard(page, KEYBOARD);
  await page.waitForTimeout(330);
  await field.blur();
  await keyboard(page, 0);
  await page.waitForTimeout(500);
  const el = (await content.elementHandle())!;
  const top = (await el.boundingBox())!.y;
  const samples = await el.evaluateHandle((node) => {
    const positions: number[] = [];
    // WebKit can advance the document timeline between creating the
    // dismissal spring and checking which animations should delay unmount.
    const now = performance.now.bind(performance);
    performance.now = () => now() - 34;
    const tick = () => {
      if (!node.isConnected) return;
      if (!node.hasAttribute('data-open')) positions.push(node.getBoundingClientRect().top);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    return positions;
  });
  await page.touchscreen.tap(155, 100);
  await expect.poll(() => el.evaluate((node) => node.isConnected)).toBe(false);
  expect(
    (await samples.jsonValue()).filter((y) => y > top + 1 && y < page.viewportSize()!.height).length,
  ).toBeGreaterThan(1);
});

test('a field added after opening can focus and resize the viewport in one task', async ({ page }) => {
  // Start without fields. On Android this puts the keyboard module on the
  // cold path. The first resize can arrive before it finishes loading.
  await page.goto('/bench?rows=0');
  await page.getByTestId('trigger').tap();
  const content = page.getByTestId('content');
  await waitForRest(content);
  const original = await bottomOf(content);
  await content.evaluate((el, height) => {
    const field = document.createElement('input');
    field.style.cssText = 'height:44px;flex-shrink:0';
    el.append(field);
    field.focus({ preventScroll: true });
    (window as unknown as { keyboard: (height: number) => void }).keyboard(height);
  }, KEYBOARD);
  const field = content.locator('input');
  await expect(field).toBeFocused();
  await expect.poll(() => bottomOf(field)).toBeLessThanOrEqual(page.viewportSize()!.height - KEYBOARD);
  await field.evaluate((el) => el.blur());
  await keyboard(page, 0);
  await expect.poll(() => bottomOf(content)).toBeCloseTo(original, 0);
});
