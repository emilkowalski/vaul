import { expect, test } from '@playwright/test';
import { pointerFor, swipe, waitForRest } from '../../packages/conformance/src/gestures';
import { openDrawer } from './helpers';

const scaleOf = (transform: string) => {
  if (transform === 'none') return 1;
  return Number(transform.match(/matrix\(([^,]+)/)?.[1] ?? 1);
};

test.describe('Nested drawers', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/nested-drawers');
    await openDrawer(page);
    await page.getByTestId('nested-trigger').click();
    await expect(page.getByTestId('nested-content')).toBeVisible();
    await waitForRest(page.getByTestId('nested-content'));
    await waitForRest(page.getByTestId('content'));
  });

  test('steps the parent back while the child is open', async ({ page }) => {
    const parent = page.getByTestId('content');
    const transform = await parent.evaluate((el) => getComputedStyle(el).transform);
    const scale = scaleOf(transform);
    const width = page.viewportSize()!.width;
    // v1 scaled the parent by (width - 16) / width and nudged it up 16px.
    expect(scale).toBeCloseTo((width - 16) / width, 3);
    const translateY = Number(transform.match(/matrix\((?:[^,]+,){5}\s*([^)]+)\)/)?.[1]);
    expect(translateY).toBeCloseTo(-16 * scale, 0);
  });

  test('Escape closes only the nested drawer', async ({ page }) => {
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => getComputedStyle(document.scrollingElement!).overflowY)).toBe('hidden');
    await expect(page.getByTestId('nested-content')).toBeHidden();
    await expect(page.getByTestId('content')).toBeVisible();
    await waitForRest(page.getByTestId('content'));
    const transform = await page.getByTestId('content').evaluate((el) => getComputedStyle(el).transform);
    expect(scaleOf(transform)).toBeCloseTo(1, 3);
  });

  test('Close inside the nested drawer closes only that drawer', async ({ page }) => {
    await page.getByTestId('nested-close').click();
    await expect(page.getByTestId('nested-changes')).toHaveText('true,false');
    await expect(page.getByTestId('nested-content')).toBeHidden();
    await expect(page.getByTestId('content')).toBeVisible();
  });

  test('swiping the nested drawer closes it and leaves the parent open', async ({ page }, testInfo) => {
    const nested = page.getByTestId('nested-content');
    await swipe(page, nested, { dy: 450, duration: 400, at: { x: 40, y: 200 }, pointer: pointerFor(testInfo) });
    await expect(nested).toBeHidden();
    await expect(page.getByTestId('content')).toBeVisible();
  });
});

test('a nested drawer with snap points leaves the parent at its partial stop', async ({ page }) => {
  await page.goto('/nested-drawers?snaps');
  await openDrawer(page);
  const parent = page.getByTestId('content');
  const top = (await parent.boundingBox())!.y;
  expect(Math.abs(top - page.viewportSize()!.height * 0.25)).toBeLessThan(2);
  await page.getByTestId('nested-trigger').dispatchEvent('click');
  const child = page.getByTestId('nested-content');
  await expect(child).toBeVisible();
  await waitForRest(child);
  await waitForRest(parent);
  expect((await parent.boundingBox())!.y).toBeGreaterThan(top - 30);
  await page.getByTestId('nested-close').dispatchEvent('click');
  await expect(child).toBeHidden();
  await waitForRest(parent);
  expect(Math.abs((await parent.boundingBox())!.y - top)).toBeLessThan(2);
});

test('a nested flick brings the parent forward in step with the child', async ({ page }) => {
  await page.goto('/nested-drawers?snaps');
  await openDrawer(page);
  await page.getByTestId('nested-trigger').click();
  const child = page.getByTestId('nested-content');
  await waitForRest(child);
  await waitForRest(page.getByTestId('content'));
  const samples = await child.evaluateHandle((node) => {
    const parent = document.querySelector('[data-testid="content"]')!;
    const differences: number[] = [];
    const sample = () => {
      const rect = node.getBoundingClientRect();
      if (!rect.height || rect.top >= innerHeight) return;
      const stack = Number(getComputedStyle(parent).getPropertyValue('--drawer-stack'));
      const progress = Number(getComputedStyle(node).getPropertyValue('--drawer-progress'));
      differences.push(Math.abs(stack - progress));
      requestAnimationFrame(sample);
    };
    window.addEventListener('touchend', () => requestAnimationFrame(sample), { capture: true, once: true });
    return differences;
  });
  await swipe(page, child, {
    dy: page.viewportSize()!.height * 0.33,
    duration: 110,
    pointer: 'touch',
    at: { x: 40, y: 60 },
  });
  await expect(child).toBeHidden();
  const differences = await samples.jsonValue();
  expect(differences.length).toBeGreaterThan(2);
  expect(Math.max(...differences)).toBeLessThan(0.06);
});

test('the drawers below step back in the same frame a new one rises', async ({ page }) => {
  await page.goto('/playground?native&clean#nesting');
  await page.waitForLoadState('networkidle');
  const card = page.locator('#nesting div.rounded-xl').filter({ hasText: 'Scaled background + nested' }).last();
  await card.getByRole('button', { name: 'Open' }).click();
  const drawers = page.locator('[data-vaul-drawer][data-open]');
  await waitForRest(drawers.first());
  await page.getByRole('button', { name: 'Open child', exact: true }).click();
  await waitForRest(drawers.nth(1));
  // Seek the opening rather than sample it live, so a slow frame can't hide a late start.
  const samples = await page.getByRole('button', { name: 'Open grandchild' }).evaluate(async (trigger: HTMLElement) => {
    trigger.click();
    const frame = () => new Promise(requestAnimationFrame);
    let child: HTMLElement | undefined;
    let slide: Animation | undefined;
    while (!slide) {
      await frame();
      child = Array.from(document.querySelectorAll<HTMLElement>('[data-vaul-drawer][data-open]'))[2];
      slide = child?.getAnimations().find((a) => (a.effect as KeyframeEffect).getKeyframes()[0]?.translate);
    }
    const parents = Array.from(document.querySelectorAll<HTMLElement>('[data-vaul-drawer][data-open]')).slice(0, 2);
    const end = slide.effect!.getComputedTiming().endTime;
    const together = document
      .getAnimations()
      .filter((a) => a.timeline === document.timeline && a.effect?.getComputedTiming().endTime === end);
    together.forEach((a) => a.pause());
    const top = () => child!.getBoundingClientRect().top;
    const seek = (time: number) => together.forEach((a) => (a.currentTime = time));
    seek(0);
    const from = Math.min(top(), innerHeight);
    seek(Number(end) - 0.01);
    const to = top();
    return [16, 32, 64, 128, 256].map((time) => {
      seek(time);
      return {
        shown: (from - top()) / (from - to),
        stacks: parents.map((el) => Number(getComputedStyle(el).getPropertyValue('--drawer-stack')) % 1),
      };
    });
  });
  expect(samples[0]!.shown).toBeGreaterThan(0.01);
  for (const { shown, stacks } of samples) {
    for (const stack of stacks) expect(Math.abs(stack - shown)).toBeLessThan(0.015);
  }
});

test('iOS moves the page and the drawers below off the main thread, also when two close in a row', async ({
  page,
}, info) => {
  test.skip(!info.project.name.startsWith('iphone'));
  await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
  await page.goto('/playground?native&clean#nesting');
  await page.waitForLoadState('networkidle');
  const card = page.locator('#nesting div.rounded-xl').filter({ hasText: 'Scaled background + nested' }).last();
  await card.getByRole('button', { name: 'Open' }).click();
  const drawers = page.locator('[data-vaul-drawer][data-open]');
  await waitForRest(drawers.first());
  await page.getByRole('button', { name: 'Open child', exact: true }).click();
  await waitForRest(drawers.nth(1));
  await page.getByRole('button', { name: 'Open grandchild' }).click();
  await waitForRest(drawers.nth(2));
  const results = await page.evaluate(async () => {
    const wrapper = document.querySelector<HTMLElement>('[data-vaul-drawer-wrapper]')!;
    const root = document.querySelector<HTMLElement>('[data-vaul-drawer][data-open]')!;
    const close = async () => {
      const count = document.querySelectorAll('[data-vaul-drawer][data-open]').length;
      const target = document.activeElement ?? document.body;
      target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
      while (document.querySelectorAll('[data-vaul-drawer][data-open]').length === count) {
        await new Promise(requestAnimationFrame);
      }
    };
    // What moves an element without the main thread, and how far that is from where its variable has it.
    const check = (el: HTMLElement, property: 'transform' | 'scale') => {
      const moving = el.getAnimations().filter((a) => {
        const [frame] = (a.effect as KeyframeEffect).getKeyframes();
        return a.timeline === document.timeline && frame?.[property] && frame[property] !== 'none';
      });
      const effect = moving.at(-1)?.effect as KeyframeEffect | undefined;
      if (!effect) return { moving: 0, difference: Infinity };
      moving.at(-1)!.pause();
      moving.at(-1)!.currentTime = 80;
      const numbers = () =>
        getComputedStyle(el)
          [property].match(/-?[\d.]+/g)!
          .map(Number);
      const shown = numbers();
      const frames = effect.getKeyframes();
      const variable = Object.keys(frames[0]!).find((key) => key.startsWith('--'))!;
      effect.setKeyframes({ [variable]: frames.map((frame) => String(frame[variable])) });
      const difference = Math.max(...numbers().map((value, index) => Math.abs(value - shown[index]!)));
      return { moving: moving.length, difference };
    };
    await close();
    await close();
    return [check(root, 'transform'), check(wrapper, 'scale')];
  });
  for (const { moving, difference } of results) {
    expect(moving).toBeGreaterThan(0);
    expect(difference).toBeLessThan(0.25);
  }
});

test('opening level three never flashes the initial drawer back to one step', async ({ page, isMobile }) => {
  test.skip(!isMobile, 'Native scroll timeline');
  await page.goto('/playground?native&clean#nesting');
  await page.waitForLoadState('networkidle');
  const card = page.locator('#nesting div.rounded-xl').filter({ hasText: 'Three levels' }).last();
  await card.getByRole('button', { name: 'Open' }).tap();
  const drawers = page.locator('[data-vaul-drawer][data-open]');
  await waitForRest(drawers.first());
  await page.getByRole('button', { name: 'Level 2' }).tap();
  await waitForRest(drawers.nth(1));
  const widths = await drawers.first().evaluateHandle((node) => {
    const values: number[] = [];
    const sample = () => {
      values.push(node.getBoundingClientRect().width);
      if (node.isConnected && values.length < 300) requestAnimationFrame(sample);
    };
    sample();
    return values;
  });
  await page.getByRole('button', { name: 'Level 3' }).tap();
  await waitForRest(drawers.nth(2));
  await page.waitForTimeout(150);
  const samples = await widths.jsonValue();
  expect(samples[0]! - samples.at(-1)!).toBeCloseTo(16, 0);
  let smallest = Infinity;
  for (const width of samples) {
    smallest = Math.min(width, smallest);
    expect(width - smallest).toBeLessThan(1);
  }
  await page.getByRole('button', { name: 'Close', exact: true }).last().tap();
  await expect(drawers).toHaveCount(2);
  await expect.poll(async () => Math.abs((await drawers.first().boundingBox())!.width - samples[0]!)).toBeLessThan(1);
});

test('a nested side drawer reveals the parent edge and brings it back on release', async ({ page }) => {
  await page.goto('/playground?native&clean#nesting');
  await page.waitForLoadState('networkidle');
  const card = page.locator('#nesting div.rounded-xl').filter({ hasText: 'Nested side drawers' }).last();
  await card.getByRole('button', { name: 'Open' }).click();
  const drawers = page.locator('[data-vaul-drawer-direction="right"][data-open]');
  const parent = drawers.first();
  const sheets = page
    .locator('[data-slot="drawer-viewport"] > [data-driver]')
    .filter({ has: page.locator('[data-vaul-drawer-direction="right"][data-open]') });
  const native = (await parent.getAttribute('data-driver')) === 'scroll-snap';
  await waitForRest(native ? sheets.first() : parent);
  const rest = (await parent.boundingBox())!;
  const trigger = page.getByRole('button', { name: 'Advanced' });
  for (let i = 0; i < 2; i++) {
    await trigger.click();
    await expect(drawers).toHaveCount(2);
    const child = drawers.nth(1);
    await waitForRest(native ? sheets.nth(1) : child);
    const back = (await parent.boundingBox())!;
    const front = (await child.boundingBox())!;
    expect(front.x - back.x).toBeCloseTo(16, 0);
    expect(back.y - rest.y).toBeCloseTo(8, 0);
    expect(rest.height - back.height).toBeCloseTo(16, 0);
    if (native && !i) {
      const host = sheets.nth(1).locator('..');
      await host.evaluate((el) => {
        el.dispatchEvent(new Event('touchstart'));
        el.style.scrollSnapType = 'none';
        el.scrollTop -= el.firstElementChild!.clientHeight / 2;
      });
      await expect.poll(async () => rest.x - (await parent.boundingBox())!.x).toBeCloseTo(8, 0);
      await host.evaluate((el) => {
        el.dispatchEvent(new Event('touchmove'));
        el.dispatchEvent(new Event('touchend'));
        el.scrollTop = 0;
        el.dispatchEvent(new Event('scroll'));
        el.dispatchEvent(new Event('scrollend'));
      });
    } else await page.keyboard.press('Escape');
    await expect(drawers).toHaveCount(1);
    await expect.poll(async () => (await parent.boundingBox())!.x).toBeCloseTo(rest.x, 0);
    await expect.poll(async () => (await parent.boundingBox())!.height).toBeCloseTo(rest.height, 0);
  }
});
