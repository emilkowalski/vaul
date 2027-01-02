import { expect, type CDPSession, type Locator, type Page, type TestInfo } from '@playwright/test';

export type SwipeOptions = {
  /** Horizontal travel in px. */
  dx?: number;
  /** Vertical travel in px. */
  dy?: number;
  /** How long the move takes, in ms. A short one is a flick. */
  duration?: number;
  /** Offset the input clock from the document clock, in ms. */
  clockOffset?: number;
  /** Where to press, relative to the element's top left. Defaults to its center. */
  at?: { x: number; y: number };
  pointer?: 'mouse' | 'touch';
  /** How long to hold still before lifting, in ms, which bleeds off the velocity. */
  holdBeforeRelease?: number;
  /** A selector whose computed `translate` is read just before lifting, and returned. */
  measure?: string;
};

/**
 * Drags inside the page, one move per animation frame, so the speed of a swipe is the same in
 * every browser instead of depending on how fast the test runner sends input. Touch swipes
 * dispatch pointer events and touch-shaped events, since WebKit can't construct `Touch`.
 */
export async function swipe(
  page: Page,
  target: Locator,
  options: SwipeOptions,
): Promise<{ x: number; y: number } | null> {
  await target.waitFor({ state: 'visible' });
  return target.evaluate(
    async (element, { at, dx, dy, duration, pointer, hold, measure, clockOffset }) => {
      const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
      const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      // Measured here rather than in the runner, so the press lands where the element is now.
      const box = element.getBoundingClientRect();
      const start = at
        ? { x: box.left + at.x, y: box.top + at.y }
        : { x: box.left + box.width / 2, y: box.top + box.height / 2 };
      const target = document.elementFromPoint(start.x, start.y) ?? element;

      // Stamps an event with the moment it represents, like a digitizer sample.
      const stamp = <E extends Event>(event: E, time: number) =>
        Object.defineProperty(event, 'timeStamp', { value: time + clockOffset, configurable: true });

      const fire = (type: string, x: number, y: number, time = performance.now()) => {
        const pointerType = pointer;
        const down = type === 'down';
        const up = type === 'up';
        const pointerEvent = new PointerEvent(`pointer${type}`, {
          pointerId: 7,
          pointerType,
          isPrimary: true,
          button: down || up ? 0 : -1,
          buttons: up ? 0 : 1,
          clientX: x,
          clientY: y,
          bubbles: true,
          cancelable: true,
          composed: true,
        });
        target.dispatchEvent(stamp(pointerEvent, time));
        if (pointer !== 'touch') return;

        const touchType = down ? 'touchstart' : up ? 'touchend' : 'touchmove';
        const touch = { identifier: 7, target, clientX: x, clientY: y, pageX: x, pageY: y, screenX: x, screenY: y };
        const list = (items: object[]) => Object.assign([...items], { item: (i: number) => items[i] ?? null });
        const touchEvent = new Event(touchType, { bubbles: true, cancelable: true, composed: true });
        Object.defineProperties(touchEvent, {
          touches: { value: list(up ? [] : [touch]) },
          targetTouches: { value: list(up ? [] : [touch]) },
          changedTouches: { value: list([touch]) },
        });
        target.dispatchEvent(stamp(touchEvent, time));
      };

      // Moves go out once per frame, but carry a sample every 8ms like a real touchscreen.
      // A frame that runs long under load then still yields an even stream of samples,
      // instead of one big jump that reads as a different velocity.
      const sampleEvery = 8;
      const position = (time: number) => {
        const t = Math.min(1, Math.max(0, (time - began) / duration));
        return [start.x + dx * t, start.y + dy * t] as const;
      };
      const began = performance.now();
      fire('down', start.x, start.y, began);
      let sampled = began;
      while (sampled < began + duration) {
        const now = Math.min(await frame(), began + duration);
        for (let time = sampled + sampleEvery; time <= now; time += sampleEvery) {
          fire('move', ...position(time), time);
          sampled = time;
        }
        if (now >= began + duration) break;
      }
      const end = began + duration;
      fire('move', start.x + dx, start.y + dy, Math.max(sampled, end));
      if (hold) await wait(hold);
      let measured: { x: number; y: number } | null = null;
      const measuredEl = measure ? document.querySelector(measure) : null;
      if (measuredEl) {
        const [x = '0', y = '0'] = getComputedStyle(measuredEl).translate.split(' ');
        measured = { x: parseFloat(x) || 0, y: parseFloat(y) || 0 };
      }
      fire('up', start.x + dx, start.y + dy, hold ? performance.now() : Math.max(sampled, end));
      return measured;
    },
    {
      clockOffset: options.clockOffset ?? 0,
      at: options.at ?? null,
      dx: options.dx ?? 0,
      dy: options.dy ?? 0,
      duration: options.duration ?? 300,
      pointer: options.pointer ?? 'mouse',
      hold: options.holdBeforeRelease ?? 0,
      measure: options.measure ?? null,
    },
  );
}

export async function touchSwipe(
  page: Page,
  from: { x: number; y: number },
  dy: number,
  { ms = 200, release = true, client }: { ms?: number; release?: boolean; client?: CDPSession } = {},
) {
  const cdp = client ?? (await page.context().newCDPSession(page));
  // CDP can take several frames to acknowledge each move. Preserve the
  // requested finger velocity even when other browsers are running.
  const start = Date.now();
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', elapsed: number, y?: number) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      timestamp: (start + elapsed) / 1000,
      touchPoints: y === undefined ? [] : [{ x: Math.round(from.x), y: Math.round(y) }],
    });
  await send('touchStart', 0, from.y);
  const steps = Math.max(4, Math.round(ms / 16));
  for (let step = 1; step <= steps; step++) {
    const elapsed = (ms * step) / steps;
    const remaining = start + elapsed - Date.now();
    if (remaining > 0) await page.waitForTimeout(remaining);
    await send('touchMove', elapsed, from.y + (dy * step) / steps);
  }
  if (release) await send('touchEnd', ms + 1);
  return cdp;
}

/** Whether the project emulates a touch screen, which decides how gestures are sent. */
export const pointerFor = (testInfo: TestInfo) => (testInfo.project.use.hasTouch ? 'touch' : 'mouse');

/**
 * Waits until the drawer has settled: no pending or running animations (a freshly
 * created animation is briefly `paused` before it starts), no drag in progress,
 * and the same position on two consecutive frames.
 */
export async function waitForRest(locator: Locator) {
  await expect
    .poll(
      () =>
        locator.evaluate(async (el) => {
          const busy = () =>
            // Scroll-linked animations (the scroll-snap driver's) never finish; only timed ones count.
            el
              .getAnimations()
              .some(
                (a) =>
                  (!a.timeline || a.timeline instanceof DocumentTimeline) &&
                  (a.playState === 'running' || a.playState === 'paused' || a.pending),
              ) ||
            el.hasAttribute('data-dragging') ||
            el.hasAttribute('data-starting-style') ||
            el.hasAttribute('data-ending-style');
          if (busy()) return false;
          const before = el.getBoundingClientRect();
          await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
          const after = el.getBoundingClientRect();
          return !busy() && before.top === after.top && before.left === after.left;
        }),
      { timeout: 5000 },
    )
    .toBe(true);
}
