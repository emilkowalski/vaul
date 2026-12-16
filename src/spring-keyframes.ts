import { WRAPPER_SELECTOR } from './constants';

/**
 * UI SDK animates its springs as `linear(…)` easings, which Safari only runs on the main thread,
 * where an opening drawer competes with React mounting it. The same curve written out as
 * keyframes runs on the compositor, so this rewrites an element's animations that way.
 */

/** For an animation's two values, the value at each point between them, or `null` to leave it be. */
type Mix = (from: string, to: string) => ((amount: number) => string) | null;

/**
 * Where scroll-linked animations on a native viewport end their range, for one whose scroll range
 * Vaul shortened (`endAtOpen`). UI SDK makes them anew whenever the drawer comes to rest.
 */
export const scrollRangeEnds = new WeakMap<Element, string>();

// Button, Escape and outside closes create their spring in the SDK root's
// layout effect, after the content has already checked for a running exit.
const closing = new WeakSet<HTMLElement>();
export function expectExit(el: HTMLElement) {
  closing.add(el);
  queueMicrotask(() => closing.delete(el));
}

/** Rewrites the springs on an element until the returned function is called. */
export function retainSpringKeyframes(
  el: HTMLElement,
  property: 'translate' | 'opacity' | '--vaul-page-expand',
  mix: Mix,
) {
  if (typeof el.animate !== 'function' || Object.prototype.hasOwnProperty.call(el, 'animate')) return () => {};
  const animate = el.animate;
  el.animate = function (this: HTMLElement, keyframes, options) {
    const rewritten = rewrite(keyframes, options, property, mix);
    const animation = rewritten ? animate.call(this, ...rewritten) : animate.call(this, keyframes, options);
    const source = (options as { timeline?: { source?: Element | null } } | undefined)?.timeline?.source;
    const rangeEnd = source && scrollRangeEnds.get(source);
    if (rangeEnd && 'rangeEnd' in animation) (animation as Animation & { rangeEnd: string }).rangeEnd = rangeEnd;
    if (
      property === 'translate' &&
      closing.has(this) &&
      keyframes &&
      !Array.isArray(keyframes) &&
      ('translate' in keyframes || 'opacity' in keyframes) &&
      typeof options === 'object' &&
      typeof options.duration === 'number' &&
      !('timeline' in options)
    ) {
      closing.delete(this);
      // UI SDK only waits for animations starting on the current frame.
      // Its explicit startTime may already be behind the document clock.
      // A pending no-op holds presence until the actual spring settles.
      const hold = animate.call(this, null, { duration: options.duration });
      const release = () => hold.cancel();
      animation.finished.then(release, release);
    }
    return animation;
  } as HTMLElement['animate'];
  return () => {
    delete (el as { animate?: unknown }).animate;
  };
}

function rewrite(
  keyframes: Parameters<HTMLElement['animate']>[0],
  options: Parameters<HTMLElement['animate']>[1],
  property: string,
  mix: Mix,
): [PropertyIndexedKeyframes, KeyframeAnimationOptions] | null {
  if (!keyframes || Array.isArray(keyframes) || typeof options !== 'object' || options.pseudoElement) return null;
  const stops = /^linear\((.*)\)$/
    .exec(options.easing ?? '')?.[1]
    ?.split(',')
    .map(Number);
  if (!stops || stops.length < 3 || stops.some(Number.isNaN)) return null;
  // Scroll-linked ones follow the finger through the browser's own timeline, and keep their keyframes.
  if ('timeline' in options) {
    const easing = sharpenCorners(stops);
    return easing ? [keyframes as PropertyIndexedKeyframes, { ...options, easing }] : null;
  }
  const values = (keyframes as Record<string, unknown>)[property];
  if (Object.keys(keyframes).length !== 1 || !Array.isArray(values) || values.length !== 2) return null;
  startNow(stops);
  const at = mix(String(values[0]), String(values[1]));
  if (!at) return null;
  return [{ [property]: stops.map(at) } as PropertyIndexedKeyframes, { ...options, easing: 'linear' }];
}

/**
 * The overlay and the page behind wait while a drawer opening from 120px below the screen comes
 * into view. It rises from the edge (see `mixTranslate`), so they start along with it.
 */
function startNow(stops: number[]) {
  const first = stops.findIndex((stop) => stop > 0);
  if (stops[0] !== 0 || first < 2) return;
  const until = Math.min(first * 2, stops.length - 1);
  for (let index = 1; index < until; index++) stops[index] = (stops[until]! * index) / until;
}

/**
 * UI SDK samples a scroll-linked curve at 61 even points, and the dimming and the page's scale
 * have a corner at a snap point: flat below it, rising above. Between two samples, the corner is
 * cut, so at a snap point where the page should stay undimmed and unscaled it's dimmed by up to 3%
 * and scaled by about 1%. The segments either side are straight, so the corner is put back where
 * they meet. Returns `null` when there's no cut corner.
 */
export function sharpenCorners(stops: number[]) {
  const last = stops.length - 1;
  const bends = (index: number) => Math.abs(stops[index - 1]! - 2 * stops[index]! + stops[index + 1]!) > 1e-3;
  const points = stops.map((value, index) => [index / last, value] as [number, number]);
  let changed = false;
  // A corner exactly on a sample bends at that sample alone; one between samples bends at both.
  for (let index = last - 2; index >= 2; index--) {
    if (!bends(index) || !bends(index + 1)) continue;
    const before = stops[index]! - stops[index - 1]!;
    const after = stops[index + 2]! - stops[index + 1]!;
    if (Math.abs(before - after) < 1e-6) continue;
    // Where the line through samples index-1 and index meets the one through index+1 and index+2.
    const x = (stops[index + 1]! - after * (index + 1) - stops[index]! + before * index) / (before - after);
    if (!(x > index && x < index + 1)) continue;
    points.splice(index + 1, 0, [x / last, stops[index]! + before * (x - index)]);
    changed = true;
  }
  if (!changed) return null;
  return `linear(${points.map(([x, y]) => `${round(y)} ${round(x * 100)}%`).join(', ')})`;
}

const round = (value: number) => Math.round(value * 1e4) / 1e4;

export const mixNumber: Mix = (from, to) => (amount) => String(round(+from + (+to - +from) * amount));

const parseTranslate = (value: string) => {
  const match = /^(-?[\d.]+)(?:px)?(?: (-?[\d.]+)(?:px)?)?$/.exec(value);
  return match && ([Number(match[1]), Number(match[2] ?? 0)] as const);
};

const interrupted = new WeakMap<HTMLElement, readonly [number, number]>();

export function captureInterruptedEntry(el: HTMLElement, animations: Animation[]) {
  if (el.dataset.driver !== 'pointer') return;
  const opening = animations.some(
    ({ effect, playState }) =>
      (playState === 'running' || playState === 'paused') &&
      (effect as KeyframeEffect | null)?.getKeyframes?.()[0]?.translate !== undefined,
  );
  if (!opening) return;
  const position = parseTranslate(getComputedStyle(el).translate);
  if (!position) return;
  interrupted.set(el, position);
  queueMicrotask(() => interrupted.delete(el));
}

/**
 * UI SDK opens a bottom drawer from 120px below the screen, which is right for closing behind the
 * browser's toolbars, but as it opens those frames look like a delay. It rises from the edge.
 */
export function mixTranslate(el: HTMLElement): Mix {
  return (from, to) => {
    const start = interrupted.get(el) ?? parseTranslate(from);
    interrupted.delete(el);
    const end = parseTranslate(to);
    if (!start || !end) return null;
    let y = start[1];
    if (
      end[1] < y &&
      !el.hasAttribute('data-dragging') &&
      (el.dataset.driver === 'scroll-snap' || el.dataset.vaulDrawerDirection === 'bottom')
    ) {
      const { marginTop, marginBottom } = getComputedStyle(el);
      const gap = el.dataset.driver === 'scroll-snap' ? -parseFloat(marginTop) : parseFloat(marginBottom);
      y = Math.max(end[1], Math.min(y, el.offsetHeight + (gap || 0)));
    }
    return (amount) => `${round(start[0] + (end[0] - start[0]) * amount)}px ${round(y + (end[1] - y) * amount)}px`;
  };
}

/**
 * The SDK uses the input timestamp as the spring start. A late sample skips
 * frames, while a sample ahead of performance.now() leaves the spring paused
 * like an entrance, with no entrance callback to start it. Queue the whole
 * release for the browser's next paint, on one clock.
 */
export function alignRelease(
  content: HTMLElement,
  overlay: HTMLElement | null,
  animations: Animation[],
  parents: readonly { current: HTMLElement | null }[],
  mode: 'default' | 'preserve' | 'settle',
) {
  const view = content.ownerDocument.defaultView;
  if (!view || content.dataset.driver !== 'pointer') return false;
  const waiting = (a: Animation) =>
    a.playState === 'paused' && a.startTime === null && a.currentTime === 0 && a.pending;
  const slide = animations.find((a) => {
    if (!waiting(a) && (mode === 'settle' || a.playState !== 'running')) return false;
    const frame = (a.effect as KeyframeEffect | null)?.getKeyframes?.()[0];
    return frame?.translate !== undefined || (waiting(a) && frame?.opacity !== undefined);
  });
  if (!slide) return false;
  const start = slide.startTime;
  const duration = Number(slide.effect!.getComputedTiming().endTime);
  const wrapper = content.ownerDocument.querySelector(WRAPPER_SELECTOR);
  // A paused batch has no start time. Match the SDK's effect properties
  // and duration so unrelated animations remain paused.
  const release = [
    ...animations,
    ...((overlay ?? content.parentElement)?.getAnimations() ?? []),
    ...(wrapper?.getAnimations() ?? []),
    ...parents.flatMap(({ current }) => current?.getAnimations() ?? []),
  ].filter(
    (a) =>
      a === slide ||
      (waiting(slide)
        ? waiting(a) && a.effect?.getComputedTiming().endTime === duration && isSheetEffect(a)
        : start !== null && a.startTime === start && a.playState === 'running'),
  );
  // A snap or a return to rest stays mounted. Only restart a spring
  // stranded at zero, preserving the SDK's timing for normal settles.
  if (mode === 'settle') {
    for (const animation of release) animation.play();
    return true;
  }
  // Only bottom sheets travel another 120px behind the browser toolbar.
  // The other edges have just 32px of bleed. Stretching those springs
  // slows the sheet down in the middle of a flick.
  const bottom = content.dataset.vaulDrawerDirection === 'bottom';
  const stretch = mode === 'default' && bottom && isBottomFlick(slide.effect as KeyframeEffect, duration);
  // Keep the release running. Pausing through the first paint can freeze
  // WebKit's composited layer even while getBoundingClientRect advances.
  // The pointer driver includes the last unpainted touch sample in its
  // release. Avoid adding another head start on top and side flicks.
  const frame = Number(content.ownerDocument.timeline.currentTime);
  const lead = mode === 'default' && !bottom ? 0 : 6;
  const startAt = Math.max(frame, view.performance.now() - lead);
  for (const animation of release) {
    if (stretch && animation.effect) stretchVisibleTravel(animation.effect as KeyframeEffect);
    if (animation.playState === 'paused') animation.play();
    animation.startTime = startAt;
  }
  // The SDK only waits for animations starting in the current frame. The
  // document clock can advance during focus restoration, so give presence
  // a pending, nonvisual animation even when the slide is already running.
  const hold = content.animate(null, { duration });
  slide.finished.then(
    () => hold.cancel(),
    () => hold.cancel(),
  );
  return true;
}

function isSheetEffect(animation: Animation) {
  const frame = (animation.effect as KeyframeEffect | null)?.getKeyframes?.()[0];
  return (
    !!frame &&
    Object.keys(frame).some(
      (key) =>
        key.startsWith('--drawer-') || key === '--vaul-page-expand' || key === '--vaul-page-scale' || key === 'opacity',
    )
  );
}

/** Leave slow, distance-based dismissals on their original spring. */
function isBottomFlick(effect: KeyframeEffect, duration: number) {
  const frames = effect.getKeyframes();
  if (frames.length < 3) return false;
  const from = parseTranslate(String(frames[0]!.translate));
  const next = parseTranslate(String(frames[1]!.translate));
  const third = parseTranslate(String(frames[2]!.translate));
  if (!from || !next || !third) return false;
  // A tall sheet accelerates appreciably even in the first sample. Extrapolate
  // the two interval velocities back to finger-up to subtract that acceleration.
  const interval = frames[1]!.computedOffset * duration;
  const firstStep = next[1] - from[1];
  const secondStep = third[1] - next[1];
  return (3 * firstStep - secondStep) / (2 * interval) > 0.5;
}

/** Keep the SDK's descending progress curves inside the new timing curve. */
function stretchVisibleTravel(effect: KeyframeEffect) {
  const { easing } = effect.getTiming();
  if (easing !== 'linear') {
    const frames = effect.getKeyframes();
    if (frames.length !== 2 || !easing?.startsWith('linear(')) return;
    frames[0]!.easing = easing;
    effect.setKeyframes(frames);
  }
  effect.updateTiming({ easing: 'cubic-bezier(0.12, 0.12, 0.65, 0.12)' });
}
