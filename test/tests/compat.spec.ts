import { expect, test, type Page } from '@playwright/test';
import { pointerFor, swipe, waitForRest } from '../../packages/conformance/src/gestures';
import { openDrawer } from './helpers';

const log = (page: Page) => page.getByTestId('log').locator('li').allTextContents();

test.describe('v1 and Radix contracts', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/compat');
  });

  test('a drawer inside a form is not part of the form', async ({ page }) => {
    await openDrawer(page, 'form-trigger', 'form-content');
    await page.getByTestId('form-input').fill('Emil');
    await page.getByTestId('form-input').press('Enter');
    await page.waitForTimeout(200);
    await expect(page.getByTestId('submits')).toHaveText('Submits 0');
    expect(await page.getByTestId('form-input').evaluate((input: HTMLInputElement) => input.form)).toBeNull();
  });

  test('Portal forceMount keeps the content and its state while closed', async ({ page }) => {
    await expect(page.getByTestId('mounted-content')).toBeAttached();
    await openDrawer(page, 'mounted-trigger', 'mounted-content');
    await page.getByTestId('mounted-input').fill('Draft');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('mounted-content')).toBeHidden();
    await expect(page.getByTestId('mounted-content')).toBeAttached();
    await page.getByTestId('mounted-trigger').click();
    await expect(page.getByTestId('mounted-input')).toHaveValue('Draft');
  });

  test('onEscapeKeyDown and onPointerDownOutside run even when the drawer is not dismissible', async ({ page }) => {
    await openDrawer(page, 'locked-trigger', 'locked-content');
    await page.keyboard.press('Escape');
    await page.mouse.click(10, 10);
    await expect.poll(() => log(page)).toEqual(['escape', 'pointerDownOutside']);
    await expect(page.getByTestId('locked-content')).toBeVisible();
    await page.getByTestId('locked-close').click();
    await expect(page.getByTestId('locked-content')).toBeHidden();
  });

  test('onCloseAutoFocus preventDefault keeps focus off the trigger', async ({ page }) => {
    await openDrawer(page, 'focus-trigger', 'focus-content');
    await page.getByTestId('focus-close').click();
    await expect(page.getByTestId('focus-content')).toBeHidden();
    await expect.poll(() => log(page)).toEqual(['closeAutoFocus']);
    await expect(page.getByTestId('focus-trigger')).not.toBeFocused();
  });

  test('a non-modal drawer has no overlay, so the page stays usable', async ({ page }) => {
    await openDrawer(page, 'nonmodal-trigger', 'nonmodal-content');
    await expect(page.getByTestId('nonmodal-overlay')).toHaveCount(0);
    await expect(page.getByTestId('nonmodal-content')).not.toHaveAttribute('aria-modal', 'true');
    await page.getByTestId('behind').click();
    await expect(page.getByTestId('behind')).toHaveText('Behind 1');
    // Like v1: outside presses are reported but don't close a non-modal drawer.
    await expect.poll(() => log(page)).toContain('nonmodal:pointerDownOutside');
    expect(await log(page)).toContain('nonmodal:interactOutside');
    await expect(page.getByTestId('nonmodal-content')).toBeVisible();
  });
});

test.describe('Drag callbacks, v1 contract', () => {
  test('onDrag receives the content as currentTarget', async ({ page }, testInfo) => {
    await page.goto('/callbacks');
    await openDrawer(page);
    await swipe(page, page.getByTestId('body'), {
      dy: 120,
      duration: 300,
      holdBeforeRelease: 150,
      pointer: pointerFor(testInfo),
    });
    await expect(page.getByTestId('drag-target')).toHaveText('content');
  });

  test('a swipe the owner refuses is reported as staying open', async ({ page }, testInfo) => {
    await page.goto('/callbacks?refuse=true');
    const content = page.getByTestId('content');
    await expect(content).toBeVisible();
    await waitForRest(content);
    const height = (await content.boundingBox())!.height;
    await swipe(page, page.getByTestId('body'), { dy: height * 0.8, duration: 400, pointer: pointerFor(testInfo) });
    await expect.poll(() => page.getByTestId('log').locator('li').allTextContents()).toContain('release:true');
    await waitForRest(content);
    await expect(content).toBeVisible();
    expect(await page.getByTestId('log').locator('li').allTextContents()).not.toContain('release:false');
  });

  test('removing data-vaul-no-drag makes the area draggable again', async ({ page }, testInfo) => {
    await page.goto('/callbacks');
    await openDrawer(page);
    const content = page.getByTestId('content');
    const height = (await content.boundingBox())!.height;
    await swipe(page, page.getByTestId('no-drag'), { dy: 100, duration: 200, pointer: pointerFor(testInfo) });
    await page.waitForTimeout(300);
    await expect(content).toBeVisible();
    await page.getByTestId('toggle-no-drag').click();
    await expect(page.getByTestId('no-drag')).not.toHaveAttribute('data-vaul-no-drag');
    await expect(page.getByTestId('no-drag')).not.toHaveAttribute('data-drawer-no-drag');
    await swipe(page, page.getByTestId('no-drag'), { dy: height * 0.8, duration: 400, pointer: pointerFor(testInfo) });
    await expect(content).toBeHidden();
  });
});

test.describe('Custom container', () => {
  test('an absolutely positioned drawer stays inside its container', async ({ page }) => {
    await page.goto('/parent-container');
    await page.getByText('Open Drawer').first().click();
    const content = page.locator('[data-vaul-drawer]');
    await expect(content).toBeVisible();
    await waitForRest(content);
    const container = (await page.locator('.w-\\[440px\\]').first().boundingBox())!;
    const box = (await content.boundingBox())!;
    expect(Math.abs(box.x - container.x)).toBeLessThan(1);
    expect(Math.abs(box.width - container.width)).toBeLessThan(1);
    expect(Math.abs(box.y + box.height - (container.y + container.height))).toBeLessThan(1);
    const overlay = (await page.locator('[data-vaul-overlay]').boundingBox())!;
    expect(Math.abs(overlay.width - container.width)).toBeLessThan(1);
    expect(Math.abs(overlay.height - container.height)).toBeLessThan(1);
  });
});

test.describe('Elevating other layers', () => {
  test('content added to body without an interaction in the drawer stays under it', async ({ page }) => {
    await page.goto('/third-party');
    await openDrawer(page);
    await page.waitForTimeout(1200);
    await page.evaluate(() => {
      const el = document.createElement('button');
      el.id = 'stray';
      el.textContent = 'Stray';
      el.style.cssText = 'position:fixed;top:0;left:0;width:200px;height:200px';
      document.body.append(el);
    });
    await expect(page.locator('#stray')).not.toHaveAttribute('data-vaul-elevated');
    expect(await page.evaluate(() => document.elementFromPoint(20, 20)?.id)).not.toBe('stray');
  });

  test('lifted popups are put back when the drawer closes', async ({ page }) => {
    await page.goto('/third-party');
    await openDrawer(page);
    await page.getByTestId('popover-trigger').click();
    const popover = page.getByTestId('popover-content');
    await expect(popover).toBeVisible();
    const layer = popover.locator('xpath=ancestor-or-self::*[@data-vaul-elevated]');
    await expect(layer).toHaveCount(1);
    const handle = await layer.elementHandle();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('content')).toBeHidden();
    expect(
      await handle!.evaluate((el) => [
        el.isConnected && el.hasAttribute('popover'),
        el.hasAttribute('data-vaul-elevated'),
      ]),
    ).toEqual([false, false]);
  });
});

test.describe('Observing callbacks', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/compat');
  });

  test('an onOpenAutoFocus that only observes does not focus the first field', async ({ page }) => {
    await openDrawer(page, 'observe-trigger', 'observe-content');
    await expect.poll(() => log(page)).toEqual(['openAutoFocus']);
    // Focus goes to the drawer, not the input, so a touch open doesn't pop up the keyboard.
    await expect(page.getByTestId('observe-input')).not.toBeFocused();
    await expect(page.getByTestId('observe-content')).toBeFocused();
  });

  test("re-rendering doesn't reattach the content's callback ref", async ({ page }) => {
    await openDrawer(page, 'observe-trigger', 'observe-content');
    const calls = () => page.evaluate(() => (window as unknown as { refCalls: number }).refCalls);
    const before = await calls();
    for (let index = 0; index < 3; index++) await page.getByTestId('observe-rerender').click();
    expect(await calls()).toBe(before);
  });
});

test.describe('Toasts', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/compat');
  });

  test('a toaster mounted before the drawer opened shows and works above it', async ({ page }) => {
    await openDrawer(page, 'observe-trigger', 'observe-content');
    const toast = page.getByTestId('toast');
    const box = (await toast.boundingBox())!;
    const hit = await page.evaluate(
      ([x, y]) => document.elementFromPoint(x, y)?.getAttribute('data-testid'),
      [box.x + box.width / 2, box.y + box.height / 2],
    );
    expect(hit).toBe('toast');
    await toast.click();
    await expect(toast).toHaveText('Toast 1');
    await expect(page.getByTestId('observe-content')).toBeVisible();
  });

  test('a Sonner toast shown from inside the drawer goes above it and its action works', async ({ page }) => {
    await openDrawer(page, 'observe-trigger', 'observe-content');
    await page.getByTestId('observe-toast').click();
    const toaster = page.locator('ol[data-sonner-toaster]', { hasText: 'Saved' });
    await expect(toaster).toHaveAttribute('data-vaul-elevated', '');
    await page.getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => log(page)).toContain('undo');
    await expect(page.getByTestId('observe-content')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('observe-content')).toBeHidden();
    // Undo dismissed the toast; nothing stays lifted once the drawer is closed.
    await expect(page.locator('[data-vaul-elevated]')).toHaveCount(0);
  });
});

test.describe('Scaled background, v1 contract', () => {
  test("puts the wrapper's own inline styles back after closing", async ({ page }) => {
    await page.goto('/with-scaled-background');
    const wrapper = page.locator('[data-vaul-drawer-wrapper]');
    const read = () =>
      wrapper.evaluate((el: HTMLElement) => [
        el.style.transform,
        el.style.transformOrigin,
        el.style.overflow,
        el.style.clipPath,
      ]);
    await wrapper.evaluate((el: HTMLElement) => {
      el.style.transform = 'translateX(1px)';
      el.style.transformOrigin = '10px 20px';
      el.style.overflow = 'auto';
      el.style.clipPath = 'inset(1px)';
    });
    // Compared with what the browser reports, since engines serialize some values differently.
    const before = await read();
    await openDrawer(page);
    expect(await read()).not.toEqual(before);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('content')).toBeHidden();
    await expect.poll(read).toEqual(before);
  });

  test('noBodyStyles keeps the body background', async ({ page }) => {
    await page.goto('/with-scaled-background?noBodyStyles');
    await openDrawer(page);
    await expect(page.locator('body')).not.toHaveCSS('background-color', 'rgb(0, 0, 0)');
  });
});

test.describe('Snap points without activeSnapPoint', () => {
  test('tells setActiveSnapPoint the drawer is back at the first point after closing', async ({ page }, testInfo) => {
    test.skip((page.viewportSize()?.height ?? 0) < 500, 'Snap points need a taller viewport');
    await page.goto('/with-modal-false');
    await openDrawer(page);
    const content = page.getByTestId('content');
    await swipe(page, content, {
      dy: -200,
      duration: 500,
      at: { x: 40, y: 60 },
      holdBeforeRelease: 150,
      pointer: pointerFor(testInfo),
    });
    await expect(page.getByTestId('active-snap-index')).toHaveText('1');
    await waitForRest(content);
    await swipe(page, content, { dy: 500, duration: 300, at: { x: 40, y: 60 }, pointer: pointerFor(testInfo) });
    await expect(content).toBeHidden();
    await expect(page.getByTestId('active-snap-index')).toHaveText('0');
  });
});
