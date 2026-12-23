import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { pointerFor, swipe, waitForRest } from '../../packages/conformance/src/gestures';
import { collectErrors, openDrawer } from './helpers';

const pages = [
  '/',
  '/callbacks',
  '/compat',
  '/compat-2',
  '/compat-3',
  '/controlled',
  '/default-open',
  '/different-directions',
  '/initial-snap',
  '/nested-drawers',
  '/non-dismissible',
  '/open-another-drawer',
  '/parent-container',
  '/playground',
  '/scrollable-page',
  '/scrollable-with-inputs',
  '/shadcn',
  '/third-party',
  '/with-handle',
  '/with-modal-false',
  '/with-redirect',
  '/with-scaled-background',
  '/with-snap-points',
  '/without-scaled-background',
];

test.describe('Every page', () => {
  for (const path of pages) {
    test(`${path} hydrates without errors or warnings`, async ({ page }) => {
      const errors = collectErrors(page);
      await page.goto(path);
      // Hydration warnings arrive just after load.
      await page.waitForLoadState('load');
      await page.waitForTimeout(500);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('Accessibility', () => {
  // Rules about the test pages' own markup, not the drawer.
  const pageRules = ['color-contrast', 'region', 'landmark-one-main', 'page-has-heading-one', 'heading-order'];

  test('playground instructions and scenario numbers have sufficient contrast', async ({ page }) => {
    await page.goto('/playground');
    const result = await new AxeBuilder({ page }).include('main').withRules(['color-contrast']).analyze();
    expect(result.violations.flatMap((violation) => violation.nodes.map((node) => node.target))).toEqual([]);
  });

  for (const path of ['/default-open', '/controlled', '/different-directions']) {
    test(`each drawer on ${path} has one working Close button`, async ({ page }) => {
      await page.goto(path);
      const dialog = page.getByRole('dialog');
      const close = async () => {
        await waitForRest(dialog);
        const button = dialog.getByRole('button', { name: 'Close', exact: true });
        expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
        await button.click();
        await expect(page.locator('[data-vaul-drawer]')).toHaveCount(0);
      };
      if (path === '/default-open') await close();
      const triggers = page.getByTestId(/trigger$/);
      await expect(triggers.first()).toBeVisible();
      for (const trigger of await triggers.all()) {
        await trigger.click();
        await close();
      }
    });
  }

  for (const path of ['/without-scaled-background', '/with-snap-points', '/shadcn', '/callbacks', '/third-party']) {
    test(`an open drawer on ${path} has no axe violations`, async ({ page }) => {
      await page.goto(path);
      const trigger = path === '/shadcn' ? 'trigger-bottom' : 'trigger';
      const content = path === '/shadcn' ? 'content-bottom' : 'content';
      await openDrawer(page, trigger, content);
      const results = await new AxeBuilder({ page }).include('[data-vaul-drawer]').disableRules(pageRules).analyze();
      expect(results.violations.map((violation) => `${violation.id}: ${violation.help}`)).toEqual([]);
    });
  }

  test('the drawer is a labelled, described dialog', async ({ page }) => {
    await page.goto('/shadcn');
    await openDrawer(page, 'trigger-bottom', 'content-bottom');
    const dialog = page.getByRole('dialog', { name: 'Move Goal' });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAccessibleDescription('Set your daily activity goal.');
  });

  for (const [section, example, title, region, key, axis] of [
    ['basics', 'Long scrollable content', 'Long content', 'Long content', 'PageDown', 'scrollTop'],
    ['stress', 'Heavy content', '500 rows', '500 rows', 'PageDown', 'scrollTop'],
    ['gestures', 'Horizontal scrolling inside', 'Carousel', 'Cards', 'ArrowRight', 'scrollLeft'],
  ] as const) {
    test(`keyboard users can scroll ${example} without moving the page`, async ({ page, browserName }) => {
      test.skip(browserName === 'webkit', 'WebKit requires a system preference to tab to all controls');
      await page.goto(`/playground#${section}`);
      const card = page.locator(`#${section} div.rounded-xl`).filter({ hasText: example });
      await card.getByRole('button', { name: 'Open' }).click();
      const dialog = page.getByRole('dialog', { name: title });
      await waitForRest(dialog);
      const area = dialog.getByRole('region', { name: region });
      const before = await page.evaluate(() => [scrollX, scrollY]);
      await page.keyboard.press('Tab');
      await expect(area).toBeFocused();
      await page.keyboard.press(key);
      await expect.poll(() => area.evaluate((el, prop) => el[prop], axis)).toBeGreaterThan(0);
      expect(await page.evaluate(() => [scrollX, scrollY])).toEqual(before);
    });
  }

  test('the floating chat button works in its demo and leaves other controls accessible', async ({ page }) => {
    await page.goto('/playground#layers');
    const card = page.locator('#layers div.rounded-xl').filter({ hasText: 'Floating chat button' });
    await card.getByRole('button', { name: 'Open' }).click();
    const chat = page.locator('#chat-bubble');
    await chat.click();
    await expect(chat).toHaveText('Chat (1)');
    const order = page.getByRole('dialog', { name: 'Order details' });
    await expect(order).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(order).toBeHidden();
    const trap = page.locator('#modality div.rounded-xl').filter({ hasText: 'Trap focus only' });
    await trap.getByRole('button', { name: 'Open' }).click();
    await expect(chat).toBeHidden();
    await page.getByRole('button', { name: 'One', exact: true }).click();
  });
});

test.describe('Reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });

  test('fades the drawer in place instead of sliding it', async ({ page }) => {
    await page.goto('/without-scaled-background');
    const content = page.getByTestId('content');
    // Open and sample from inside the page, so no frame of the fade is missed. The fade may sit
    // on the drawer or on the viewport around it, so the opacity is what reaches the screen.
    const samples = await page.evaluate(async () => {
      document.querySelector<HTMLElement>('[data-testid="trigger"]')!.click();
      const out: { y: number; opacity: number }[] = [];
      for (let i = 0; i < 30; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const el = document.querySelector<HTMLElement>('[data-testid="content"]');
        if (!el) continue;
        let opacity = 1;
        for (let node: Element | null = el; node; node = node.parentElement) {
          opacity *= Number(getComputedStyle(node).opacity);
        }
        const [, y = '0'] = getComputedStyle(el).translate.split(' ');
        out.push({ y: parseFloat(y) || 0, opacity });
      }
      return out;
    });
    expect(Math.max(...samples.map((sample) => Math.abs(sample.y)))).toBeLessThan(1);
    expect(Math.min(...samples.map((sample) => sample.opacity))).toBeLessThan(0.9);
    await waitForRest(content);
    await expect(content).toHaveCSS('opacity', '1');
  });

  test('still follows and closes from a swipe', async ({ page }, testInfo) => {
    await page.goto('/without-scaled-background');
    await openDrawer(page);
    const content = page.getByTestId('content');
    const height = (await content.boundingBox())!.height;
    const measured = await swipe(page, content, {
      dy: height * 0.8,
      duration: 400,
      at: { x: 40, y: 300 },
      pointer: pointerFor(testInfo),
      measure: '[data-vaul-drawer]',
    });
    expect(measured!.y).toBeGreaterThan(height * 0.5);
    await expect(content).toBeHidden();
  });
});
