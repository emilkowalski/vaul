import { expect, test, type Page } from '@playwright/test';
import { openDrawer } from './helpers';

/** Records the springs started on the drawer, its overlay and the scaled page. */
async function recordSprings(page: Page) {
  await page.addInitScript(() => {
    const animate = Element.prototype.animate;
    const log: Array<{ on: string; property: string; easing: string; frames: number; first: string }> = [];
    Object.assign(window, { springs: log });
    Element.prototype.animate = function (keyframes, options) {
      const on = ['data-vaul-drawer', 'data-vaul-overlay', 'data-vaul-drawer-wrapper'].find((name) =>
        this.hasAttribute(name),
      );
      const [property, values] = Object.entries(keyframes ?? {})[0] ?? [];
      if (
        on &&
        property &&
        /translate|transform|opacity/.test(property) &&
        typeof options === 'object' &&
        !('timeline' in options) &&
        options.easing
      ) {
        const list = values as string[];
        log.push({ on, property, easing: options.easing ?? 'linear', frames: list.length, first: list[0]! });
      }
      return animate.call(this, keyframes, options);
    };
  });
}

for (const query of ['', '?native']) {
  // Safari can't run a `linear(…)` easing on the compositor, so an opening would drop frames.
  test(`opening animates with plain keyframes ${query}`, async ({ page }) => {
    await recordSprings(page);
    await page.goto(`/with-scaled-background${query}`);
    await openDrawer(page);
    const springs = await page.evaluate(
      () =>
        (
          window as unknown as {
            springs: Array<{ on: string; property: string; easing: string; frames: number; first: string }>;
          }
        ).springs,
    );
    for (const on of ['data-vaul-drawer', 'data-vaul-overlay', 'data-vaul-drawer-wrapper']) {
      const own = springs.filter((spring) => spring.on === on);
      expect(own.length, on).toBeGreaterThan(0);
      for (const spring of own) {
        expect(spring.easing, on).toBe('linear');
        expect(spring.frames, on).toBeGreaterThan(10);
      }
    }
    // It rises from the edge of the screen, with no travel out of sight first.
    const height = await page.getByTestId('content').evaluate((el) => (el as HTMLElement).offsetHeight);
    const drawer = springs.find((spring) => spring.on === 'data-vaul-drawer')!;
    expect(parseFloat(drawer.first.split(' ')[1]!)).toBeLessThanOrEqual(height + 1);
  });
}
