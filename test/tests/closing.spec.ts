import { expect, test, type Locator } from '@playwright/test';
import { openDrawer } from './helpers';
import { swipe } from '../../packages/conformance/src/gestures';

// Seek the actual release batch so a slow CI frame can't skip the part we're testing.
function captureExit(content: Locator) {
  return content.evaluateHandle((node) => {
    const samples: Array<{ remaining: number; opacity: number; scale: number }> = [];
    const observer = new MutationObserver(() => {
      if (!node.hasAttribute('data-closed')) return;
      observer.disconnect();
      requestAnimationFrame(() => {
        const slide = node.getAnimations().find((a) => (a.effect as KeyframeEffect).getKeyframes()[0]?.translate);
        if (!slide) return;
        const overlay = document.querySelector('[data-vaul-overlay]')!;
        const wrapper = document.querySelector('[data-vaul-drawer-wrapper]')!;
        const animations = document.getAnimations().filter((a) => a.startTime === slide.startTime);
        for (const time of [0, 200, 320]) {
          for (const a of animations) a.currentTime = time;
          samples.push({
            remaining:
              node.getAttribute('data-vaul-drawer-direction') === 'left'
                ? node.getBoundingClientRect().right
                : innerHeight - node.getBoundingClientRect().top,
            opacity: Number(getComputedStyle(overlay).opacity),
            scale: Number(getComputedStyle(wrapper).getPropertyValue('--vaul-page-expand')),
          });
        }
      });
    });
    observer.observe(node, { attributes: true, attributeFilter: ['data-closed'] });
    return samples;
  });
}

for (const query of ['', '?native']) {
  test(`on iOS it leaves past the toolbar, which the page shows through ${query}`, async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
    await page.goto('/with-scaled-background' + query);
    await openDrawer(page);
    const content = page.getByTestId('content');
    const past = await content.evaluateHandle((node) => {
      const samples: number[] = [];
      const observer = new MutationObserver(() => {
        if (!node.hasAttribute('data-closed')) return;
        observer.disconnect();
        requestAnimationFrame(() => {
          const slide = node.getAnimations().find((a) => (a.effect as KeyframeEffect).getKeyframes()[0]?.translate)!;
          slide.currentTime = Number(slide.effect!.getComputedTiming().endTime) - 1;
          samples.push(node.getBoundingClientRect().top - innerHeight);
        });
      });
      observer.observe(node, { attributes: true, attributeFilter: ['data-closed'] });
      return samples;
    });
    await page.keyboard.press('Escape');
    await expect(content).toBeHidden();
    // Safari's floating toolbar and the home indicator take up about 100px.
    expect((await past.jsonValue())[0]).toBeGreaterThan(110);
  });
}

for (const query of ['', '?native']) {
  test(`on iOS the way out starts after the long frame it closes in ${query}`, async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'iPhone' }));
    await page.goto('/with-scaled-background' + query);
    await openDrawer(page);
    const content = page.getByTestId('content');
    const trace = await content.evaluateHandle((node) => {
      const samples: Array<{ time: number; top: number; rate: number }> = [];
      const rest = node.getBoundingClientRect().top;
      const observer = new MutationObserver(() => {
        if (!node.hasAttribute('data-closed')) return;
        observer.disconnect();
        // Safari repaints the page here, which a busy script stands in for.
        requestAnimationFrame((time) => {
          while (performance.now() - time < 120);
          const sample = () => {
            const slide = node.getAnimations().find((a) => (a.effect as KeyframeEffect).getKeyframes()[0]?.translate);
            if (!slide) return;
            const top = node.getBoundingClientRect().top - rest;
            samples.push({ time: Number(slide.currentTime), top, rate: slide.playbackRate });
            if (samples.length < 4) requestAnimationFrame(sample);
          };
          requestAnimationFrame(sample);
        });
      });
      observer.observe(node, { attributes: true, attributeFilter: ['data-closed'] });
      return samples;
    });
    await page.keyboard.press('Escape');
    await expect(content).toBeHidden();
    const samples = await trace.jsonValue();
    // A busy machine may not get to all four.
    expect(samples.length).toBeGreaterThan(1);
    const last = samples[samples.length - 1];
    expect(samples[0].time).toBeLessThan(20);
    expect(samples[0].top).toBeLessThan(10);
    // It does leave from there, at its usual speed.
    expect(last.time).toBeGreaterThan(samples[0].time);
    expect(last.rate).toBe(1);
  });
}

for (const mode of ['Escape', 'native Escape', 'drag', 'floating drawer', 'left drawer']) {
  test(`the exit spring slows down at the visible edge on ${mode}`, async ({ page }) => {
    await page.goto('/with-scaled-background' + (mode === 'native Escape' ? '?native' : ''));
    const gap = mode === 'floating drawer' ? 16 : 0;
    if (gap) await page.addStyleTag({ content: `[data-vaul-drawer].fixed { bottom: ${gap}px; height: 180px; }` });
    if (mode === 'left drawer') await page.locator('select').selectOption('left');
    await openDrawer(page);
    const content = page.getByTestId('content');
    const box = (await content.boundingBox())!;
    const size = mode === 'left drawer' ? box.width : box.height;
    const trace = await captureExit(content);
    if (mode === 'drag') {
      await swipe(page, content, {
        dy: size * 0.6,
        duration: 400,
        holdBeforeRelease: 150,
        pointer: 'touch',
        at: { x: 40, y: 40 },
      });
    } else await page.keyboard.press('Escape');
    await expect(content).toBeHidden();
    const samples = await trace.jsonValue();
    expect(samples).toHaveLength(3);
    const start = samples[0]!.remaining;
    expect(start / (size + gap)).toBeCloseTo(mode === 'drag' ? 0.4 : 1, 1);
    // A 0.34s critically damped spring has 12% of its travel left at 200ms and 2% at 320ms.
    expect(samples[1]!.remaining / start).toBeCloseTo(0.12, 1);
    expect(samples[2]!.remaining / start).toBeGreaterThan(0.005);
    expect(samples[2]!.remaining / start).toBeLessThan(0.04);
    for (const { remaining, opacity, scale } of samples) {
      expect(Math.abs(opacity - Math.max(0, remaining - gap) / size)).toBeLessThan(0.03);
      expect(Math.abs(scale - opacity)).toBeLessThan(0.02);
    }
  });
}
