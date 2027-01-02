import { expect, type Page } from '@playwright/test';
import { waitForRest } from '../gestures.js';
import type { Demo, Framework, Mount } from '../demo.js';
import { closed, frameworks, go, open, test } from '../harness.js';

// Exercise consumer-driven updates without the playground's switcher or event log.
async function fixture(
  page: Page,
  framework: string,
  initial: {
    options: Pick<Demo['options'], 'defaultOpen' | 'snapPoints' | 'activeSnapPoint'>;
    preventCycle?: boolean;
    inFrame?: boolean;
    press?: boolean;
    late?: boolean;
  } = { options: {} },
) {
  await page.route('**/fixture.html', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<!doctype html>
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <link rel="stylesheet" href="/vaul.css"><link rel="stylesheet" href="/playground.css">
    <style>#frame {width:320px;height:370px;margin:12px;position:relative}
    #frame .demo-overlay, #frame .demo-content {position:absolute}</style>
    <main></main><div id="frame"></div>`,
    }),
  );
  await page.goto('/fixture.html');
  return page.evaluateHandle(
    async ({ name, initial }) => {
      const load = (path: string) => import(new URL(path, location.origin).href);
      const { default: list }: { default: Framework[] } = await load('frameworks.js');
      const { mount }: { mount: Mount } = await load(list.find((item) => item.id === name)!.module);
      const events: string[] = [];
      let late: ((shown: boolean) => void) | undefined;
      const demo: Demo = {
        heading: 'Test dialog',
        description: 'Made for testing',
        trigger: 'Open',
        preventCycle: initial.preventCycle,
        options: {
          ...initial.options,
          container: initial.inFrame === false ? undefined : document.getElementById('frame'),
          onSnapPointChange: (point) => events.push('snap ' + point),
          onClose: () => events.push('close'),
          onAnimationEnd: (next) => events.push(next ? 'enter' : 'exit'),
        },
        onPress: initial.press ? () => events.push('press') : undefined,
        late: initial.late ? (show) => void (late = show) : undefined,
        content: {
          onEscapeKeyDown(event) {
            events.push('prevented');
            event.preventDefault();
          },
        },
      };
      const instance = await mount(document.querySelector('main')!, demo);
      return {
        events,
        late: (shown: boolean) => late!(shown),
        change(options: Demo['options']) {
          demo.options = { ...demo.options, ...options };
          demo.content = {};
          instance.update({ ...demo });
        },
        destroy: instance.destroy,
      };
    },
    { name: framework, initial },
  );
}

for (const framework of frameworks)
  test.describe(framework, () => {
    test('a responsive bottom margin follows the viewport and clears on close', async ({ page }) => {
      await page.setViewportSize({ width: 400, height: 760 });
      await go(page, framework);
      await page.addStyleTag({
        content: `.demo-content { position: relative; margin-bottom: 12px }
          @media (min-width: 460px) { .demo-content { margin-bottom: 42px } }`,
      });
      const panel = await open(page);
      const gap = () => panel.evaluate((el) => Math.round(innerHeight - el.getBoundingClientRect().bottom));
      await expect.poll(gap).toBe(12);
      await page.setViewportSize({ width: 490, height: 760 });
      await expect.poll(gap).toBe(42);
      const sheet = await panel.elementHandle();
      await page.getByTestId('close').click();
      await closed(page);
      // Some renderers retain the same node for the next open.
      expect(await sheet.evaluate((el) => el.style.getPropertyValue('--vaul-gap'))).toBe('');
    });

    test('Tab keeps focus visible when the owner accepts or refuses expansion', async ({ page, browserName }) => {
      // WebKit uses Option+Tab to reach buttons with default keyboard settings.
      const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
      await go(page, framework, 'controlled');
      const panel = await open(page);
      const handle = page.getByTestId('handle');
      const close = page.getByTestId('close');
      await handle.press(tab);
      await expect(panel).toHaveAttribute('data-snap-point', '0.92');
      await waitForRest(panel);
      await expect(close).toBeFocused();
      await expect(close).toBeInViewport({ ratio: 1 });
      await close.press('Enter');
      await closed(page);

      const instance = await fixture(page, framework, {
        inFrame: false,
        options: { snapPoints: [0.28, 0.55, 0.92], activeSnapPoint: 0.28 },
      });
      await open(page);
      await handle.press(tab);
      await expect.poll(() => instance.evaluate((i) => i.events)).toContain('snap 0.92');
      await expect(panel).toBeFocused();
      await waitForRest(panel);
      await expect(panel).toHaveAttribute('data-snap-point', '0.28');
      await expect(panel).toBeFocused();
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      await instance.evaluate((i) => i.destroy());
    });

    test('default open, sorted snap points and a keyboard-only resize handle', async ({ page }) => {
      const instance = await fixture(page, framework, {
        options: { defaultOpen: true, snapPoints: [0.9, 0.45] },
        preventCycle: true,
      });
      const panel = page.getByTestId('content');
      await expect(panel).toBeVisible();
      await waitForRest(panel);
      await expect(panel).toHaveAttribute('data-snap-point', '0.45');
      const handle = page.getByRole('button', { name: 'Resize drawer' });
      await handle.click();
      await waitForRest(panel);
      await expect(panel).toHaveAttribute('data-snap-point', '0.45');
      await handle.press('End');
      await expect(panel).toHaveAttribute('data-snap-point', '0.9');
      await waitForRest(panel);
      await page.getByTestId('close').click();
      await expect(panel).toBeHidden();
      await open(page);
      await expect(panel).toHaveAttribute('data-snap-point', '0.45');
      await instance.evaluate((i) => i.destroy());
    });

    test('container, cancellation, live props and teardown while open', async ({ page }) => {
      const instance = await fixture(page, framework);
      const panel = await open(page);
      const frame = page.locator('#frame');
      await expect(frame.getByRole('dialog')).toHaveAccessibleName('Test dialog');
      await expect(frame.locator('[data-slot=drawer-viewport]')).toHaveAttribute('data-vaul-framed', '');
      await expect(panel).toHaveAttribute('data-driver', 'pointer');
      await page.keyboard.press('Escape');
      await expect.poll(() => instance.evaluate((i) => i.events)).toEqual(['enter', 'prevented']);
      await expect(panel).toHaveAttribute('data-state', 'open');
      await instance.evaluate((i) => i.change({ modal: false, handleOnly: true }));
      await expect(panel).toHaveAttribute('data-vaul-handle-only', '');
      await expect(panel).not.toHaveAttribute('aria-modal', 'true');
      await expect(page.getByTestId('overlay')).toBeHidden();
      await instance.evaluate((i) => i.change({ modal: true, handleOnly: false }));
      await expect(panel).toHaveAttribute('aria-modal', 'true');
      await expect(page.getByTestId('overlay')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect.poll(() => instance.evaluate((i) => i.events)).toEqual(['enter', 'prevented', 'close', 'exit']);
      await open(page);
      await instance.evaluate((i) => i.destroy());
      await expect(page.locator('[data-slot="drawer-viewport"],[data-vaul-overlay],[inert]')).toHaveCount(0);
      await expect(frame.locator('*')).toHaveCount(0);
    });

    test('the handle becomes a button and back as snap points change while open', async ({ page }) => {
      const instance = await fixture(page, framework, { inFrame: false, options: {} });
      const panel = await open(page);
      const button = page.getByRole('button', { name: 'Resize drawer' });
      await expect(button).toHaveCount(0);
      await instance.evaluate((i) => i.change({ snapPoints: [0.45, 0.9] }));
      await waitForRest(panel);
      await button.press('End');
      await expect(panel).toHaveAttribute('data-snap-point', '0.9');
      await instance.evaluate((i) => i.change({ snapPoints: undefined }));
      await expect(button).toHaveCount(0);
      await expect(page.getByTestId('handle')).toHaveAttribute('data-vaul-handle', '');
      await instance.evaluate((i) => i.destroy());
    });

    test('a sibling that renders on its own next to an open drawer', async ({ page }) => {
      const instance = await fixture(page, framework, { inFrame: false, late: true, options: {} });
      const panel = await open(page);
      const late = page.locator('main').getByTestId('late');
      for (const count of [1, 0, 1]) {
        await instance.evaluate((i, shown) => i.late(shown), count === 1);
        await expect(late).toHaveCount(count);
      }
      await expect(panel).toHaveAttribute('data-state', 'open');
      await page.getByTestId('close').click();
      await expect(panel).toBeHidden();
      await open(page);
      await instance.evaluate((i) => i.destroy());
      await expect(late).toHaveCount(0);
      await expect(page.locator('[data-slot="drawer-viewport"],[data-vaul-overlay],[inert]')).toHaveCount(0);
    });

    // Core moves the portal, which can take it out of the element a framework delegates events to.
    test("the framework's own event handlers run inside the moved portal", async ({ page }) => {
      const instance = await fixture(page, framework, { inFrame: false, press: true, options: {} });
      await open(page);
      await page.getByTestId('action').click();
      expect(await instance.evaluate((i) => i.events)).toEqual(['enter', 'press']);
      await instance.evaluate((i) => i.destroy());
    });

    test('programmatic reopen interrupts exit without stale completion', async ({ page }) => {
      const instance = await fixture(page, framework);
      const panel = await open(page);
      await instance.evaluate((i) => i.change({ open: false }));
      await expect(panel).toHaveAttribute('data-state', 'closed');
      await instance.evaluate((i) => i.change({ open: true }));
      await expect(panel).toHaveAttribute('data-state', 'open');
      await waitForRest(panel);
      await expect(panel).toBeVisible();
      await expect(page.getByRole('dialog')).toHaveCount(1);
      expect(await instance.evaluate((i) => i.events)).toEqual(['enter', 'close', 'enter']);
      await instance.evaluate((i) => i.change({ open: false }));
      await expect(panel).toBeHidden();
      await expect.poll(() => instance.evaluate((i) => i.events)).toEqual(['enter', 'close', 'enter', 'close', 'exit']);
      await instance.evaluate((i) => i.destroy());
    });
  });
