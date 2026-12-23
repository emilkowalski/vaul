import { expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';
import { waitForRest } from '../gestures.js';
import { closed, frameworks, go, open, test } from '../harness.js';

for (const framework of frameworks)
  test.describe(framework, () => {
    test('modal semantics, focus and exit order', async ({ page, isMobile }) => {
      await go(page, framework);
      const panel = await open(page);
      await expect(panel).toHaveRole('dialog');
      await expect(panel).toHaveAccessibleName('Default drawer');
      await expect(panel).toHaveAccessibleDescription(/Drag the sheet/);
      await expect(panel).toHaveAttribute('aria-modal', 'true');
      await expect(panel).toBeFocused();
      await expect(panel).toHaveAttribute('data-driver', isMobile ? 'scroll-snap' : 'pointer');
      await expect(page.getByTestId('trigger')).toHaveAttribute('aria-controls', (await panel.getAttribute('id'))!);
      expect(await page.getByTestId('trigger').evaluate((el) => !!el.closest('[inert]'))).toBe(true);
      await page.keyboard.press('Escape');
      await closed(page);
      await expect(page.locator('#events li')).toHaveText([
        'Exit finished',
        'Closed',
        'Close · escape-key',
        'Opening finished',
        'Open · trigger-press',
      ]);
    });

    test('a second sheet steps back and restores the first one', async ({ page }) => {
      await go(page, framework, 'nested');
      const first = await open(page);
      const wrapper = page.locator('[data-vaul-drawer-wrapper]');
      await expect(wrapper).not.toHaveCSS('transform', 'none');
      const second = await open(page, 'nested-');
      await expect(second).toHaveAccessibleName('Second drawer');
      await expect(first).toHaveAttribute('data-nested-open', '');
      await page.keyboard.press('Escape');
      await expect(second).toBeHidden();
      await expect(page.getByTestId('nested-trigger')).toBeFocused();
      await expect(first).toBeVisible();
      await page.getByTestId('close').click();
      await closed(page);
      await expect(wrapper).toHaveCSS('transform', 'none');
      await expect(wrapper).toHaveCSS('scale', 'none');
    });

    test('closing a third sheet leaves the page scaled for the second', async ({ page }) => {
      await go(page, framework, 'nested');
      const wrapper = page.locator('[data-vaul-drawer-wrapper]');
      const width = async () => (await wrapper.boundingBox())!.width;
      await open(page);
      const one = await width();
      await open(page, 'nested-');
      const two = await width();
      expect(two).toBeLessThan(one - 8);
      const third = await open(page, 'nested-nested-');
      expect(await width()).toBeLessThan(two - 8);
      await page.keyboard.press('Escape');
      await expect(third).toBeHidden();
      await page.waitForTimeout(100);
      expect(await width()).toBeCloseTo(two, 0);
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('nested-content')).toBeHidden();
      await page.waitForTimeout(100);
      expect(await width()).toBeCloseTo(one, 0);
      await page.keyboard.press('Escape');
      await closed(page);
      await expect(wrapper).toHaveCSS('scale', 'none');
    });

    for (const example of ['snaps', 'controlled'])
      test(example + ' cycles and resets on reopen', async ({ page }) => {
        await go(page, framework, example);
        const panel = await open(page);
        const handle = page.getByRole('button', { name: 'Resize drawer' });
        await expect(panel).toHaveAttribute('data-snap-point', '0.28');
        await expect(panel).not.toHaveAttribute('aria-modal', 'true');
        await handle.click();
        await expect(panel).toHaveAttribute('data-snap-point', '0.55');
        await waitForRest(panel);
        await handle.press('End');
        await expect(panel).toHaveAttribute('data-snap-point', '0.92');
        await waitForRest(panel);
        await expect(panel).toHaveAttribute('aria-modal', 'true');
        await page.getByTestId('close').click();
        await closed(page);
        await open(page);
        await expect(panel).toHaveAttribute('data-snap-point', '0.28');
        await expect(page.locator('#events')).toContainText('Snap 0.55 · handle-press');
      });

    for (const example of ['locked', 'refused'])
      test(example + ' refuses escape, allows explicit close', async ({ page }) => {
        await go(page, framework, example);
        const panel = await open(page);
        await page.keyboard.press('Escape');
        await expect(page.locator('#events')).toContainText(example === 'locked' ? 'Dismiss blocked' : 'Refused');
        await expect(panel).toHaveAttribute('data-state', 'open');
        await page.getByTestId('close').click();
        await closed(page);
      });

    test('retained input survives a close', async ({ page }) => {
      await go(page, framework, 'retained');
      const retained = page.getByTestId('content');
      await expect(retained).toHaveCount(1);
      await expect(retained).toBeHidden();
      await open(page);
      const input = page.getByRole('textbox', { name: 'Note' });
      await input.fill('a long day');
      await page.getByTestId('close').click();
      await closed(page);
      await open(page);
      await expect(input).toHaveValue('a long day');
    });

    test('autofocus and reduced motion', async ({ page }) => {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await go(page, framework, 'focus');
      const panel = await open(page);
      await expect(panel.getByRole('textbox', { name: 'Note' })).toBeFocused();
      await page.getByTestId('close').click();
      await closed(page);
    });

    // iOS only opens the keyboard for a field focused as part of the tap.
    test('autofocus reaches the field before the press is over', async ({ page }) => {
      await go(page, framework, 'focus');
      const focused = await page.getByTestId('trigger').evaluate(async (trigger: HTMLElement) => {
        trigger.click();
        for (let i = 0; i < 200; i++) await Promise.resolve();
        return document.activeElement?.tagName;
      });
      expect(focused).toBe('INPUT');
    });

    test('no overlay on non-modal, switching renderer leaves no detached portals', async ({ page }) => {
      await go(page, framework, 'nonmodal');
      await open(page);
      await expect(page.getByTestId('overlay')).toBeHidden();
      const next = frameworks[(frameworks.indexOf(framework) + 1) % frameworks.length];
      await page
        .locator('label')
        .filter({ has: page.locator('input[value="' + next + '"]') })
        .click();
      await expect(page.locator('body')).toHaveAttribute('data-framework', next);
      await expect(page.locator('#mount')).toHaveAttribute('aria-busy', 'false');
      await expect(page.locator('[data-slot=drawer-viewport]')).toHaveCount(0);
      await expect(page.locator('[data-vaul-no-elevate]')).toHaveCount(1);
      await open(page);
      await page.getByTestId('close').click();
      await closed(page);
    });

    test('unmounting an open drawer gives the page back', async ({ page }) => {
      await go(page, framework, 'scaled');
      await open(page);
      const wrapper = page.locator('[data-vaul-drawer-wrapper]');
      await expect(wrapper).not.toHaveCSS('transform', 'none');
      // The page is inert behind the drawer, so the switcher can't be clicked.
      await page.locator('nav button[value="basic"]').evaluate((button: HTMLElement) => button.click());
      await expect(page.locator('#mount')).toHaveAttribute('aria-busy', 'false');
      await expect(page.locator('[inert], [data-slot=drawer-viewport]')).toHaveCount(0);
      await expect(wrapper).toHaveCSS('transform', 'none');
      await expect(wrapper).toHaveCSS('scale', 'none');
      await open(page);
      await page.keyboard.press('Escape');
      await closed(page);
    });

    test('WCAG checks on the switcher and open drawer', async ({ page, browserName }) => {
      test.skip(browserName !== 'chromium', 'axe on desktop and mobile Chromium');
      await go(page, framework, 'scroll');
      const check = () =>
        new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      for (const state of ['page', 'drawer']) {
        if (state === 'drawer') await open(page);
        const { violations } = await check();
        expect.soft(violations.map((v) => [state, v.id, v.nodes.map((n) => n.target)])).toEqual([]);
      }
    });
  });

test('switch through every renderer twice with a large list and no stale portals', async ({ page }) => {
  test.setTimeout(90000);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await go(page, frameworks.at(-1)!, 'heavy');
  for (const name of [...frameworks, ...frameworks]) {
    await page
      .locator('label')
      .filter({ has: page.locator('input[value="' + name + '"]') })
      .click();
    await expect(page.locator('#mount')).toHaveAttribute('aria-busy', 'false');
    await expect(page.locator('body')).toHaveAttribute('data-framework', name);
    const panel = await open(page);
    await expect(panel.getByRole('listitem')).toHaveCount(500);
    await expect(page.locator('[data-slot=drawer-viewport]')).toHaveCount(1);
    await page.keyboard.press('Escape');
    await closed(page);
    await expect(page.locator('[data-slot=drawer-viewport]')).toHaveCount(0);
  }
});
