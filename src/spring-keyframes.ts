import { solveSpring } from '@ui-sdk/core/gesture';
import { sheetPhysics } from '@ui-sdk/core/drawer';
import { OVERSCROLL_ROOM, TOOLBAR_BLEED, WRAPPER_SELECTOR } from './constants';

/**
 * UI SDK animates its springs as `linear(…)` easings, which Safari only runs on the main thread,
 * where an opening drawer competes with React mounting it. The same curve written out as
 * keyframes runs on the compositor, so this rewrites an element's animations that way.
 */

/** For an animation's two values, the value at each point between them, or `null` to leave it be. */
type Mix = (from: string, to: string) => ((amount: number) => string) | null;

// Keep track of the SDK's own travel and reduced-motion fade. A caller's
// animation can outlive the drawer or be paused on the very same frame.
// The SDK cancels the previous spring before starting another. Looking
// up even one element's animations can flush all pending styles on touch.
const travel = new WeakMap<HTMLElement, Animation>();

export function activeTravel(el: HTMLElement) {
  const motion = travel.get(el);
  return motion && (motion.playState === 'running' || motion.playState === 'paused') ? motion : null;
}

const closing = new WeakSet<HTMLElement>();

function holdUntilDone(el: HTMLElement, motion: Animation, duration: number) {
  // The SDK only waits for animations starting on the current frame. The
  // spring's explicit startTime may already be behind the document clock.
  const hold = el.animate(null, { duration });
  const release = () => hold.cancel();
  motion.finished.then(release, release);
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
    // The SDK samples its effects across a scroll range that includes the
    // extra room trimmed by endAtOpen. Adjust them as they're created so a
    // touch doesn't have to enumerate every animation in the document.
    if (
      source?.getAttribute('data-slot') === 'drawer-viewport' &&
      'rangeEnd' in animation &&
      typeof options === 'object' &&
      options.fill === 'both' &&
      options.easing?.startsWith('linear(') &&
      (rewritten || (keyframes && /^--(drawer-|vaul-page-scale)/.test(Object.keys(keyframes)[0] ?? '')))
    ) {
      (animation as Animation & { rangeEnd: string }).rangeEnd = `calc(100% + ${OVERSCROLL_ROOM}px)`;
    }
    if (
      property === 'translate' &&
      keyframes &&
      !Array.isArray(keyframes) &&
      typeof options === 'object' &&
      typeof options.duration === 'number' &&
      !('timeline' in options) &&
      (rewritten ||
        (options.fill === 'both' && options.duration === 150 && Array.isArray(keyframes.opacity)) ||
        ((options.fill === 'backwards' || options.fill === 'both') &&
          Array.isArray(keyframes.translate) &&
          keyframes.translate.length === Math.ceil((options.duration * 60) / 1000) + 1 &&
          (!options.easing || options.easing === 'linear')))
    ) {
      travel.set(this, animation);
      if (closing.delete(this)) holdUntilDone(this, animation, options.duration);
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
  // SDK travel samples at 120 Hz, its effects at 60 Hz. Scroll timelines
  // always use 61 samples. Leave the caller's own linear() animations alone.
  if (options.fill !== 'both' && options.fill !== 'backwards') return null;
  if (Object.keys(options).some((key) => !['duration', 'easing', 'fill', 'timeline'].includes(key))) return null;
  const stops = /^linear\((.*)\)$/
    .exec(options.easing ?? '')?.[1]
    ?.split(',')
    .map(Number);
  if (!stops || stops.length < 3 || stops.some(Number.isNaN)) return null;
  if ('timeline' in options) {
    if (stops.length !== 61) return null;
  } else {
    const hz = property === 'translate' ? 120 : 60;
    const count = Math.ceil((Number(options.duration) * hz) / 1000) + 1;
    if (stops.length !== count && !(hz === 120 && stops.length === count + 1)) return null;
  }
  const values = (keyframes as Record<string, unknown>)[property];
  if (Object.keys(keyframes).length !== 1 || !Array.isArray(values) || values.length !== 2) return null;
  if ('timeline' in options) {
    if (property === 'translate' || values[0] !== 0 || values[1] !== 1) return null;
    const offset = scrollOffsets(stops);
    if (!offset) return null;
    return [
      { [property]: [0, 0, 1, 1], offset },
      { ...options, easing: 'linear' },
    ];
  }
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
 * The overlay and page scale are flat, then linear between two stops, then flat again.
 * Recover both corners from the ramp's first and last interior samples. Four ordinary
 * keyframes keep Safari off the sampled linear(…) easing and avoid rounding the corners
 * at intermediate stops. Leave curves too short to reconstruct alone.
 */
function scrollOffsets(stops: number[]) {
  const first = stops.findIndex((value) => value > 0);
  const last = stops.length - 1;
  if (first < 1 || stops[last] !== 1) return null;
  let end = last;
  while (end > first && stops[end] === 1) end--;
  if (end === first) return null;
  const span = (end - first) / (stops[end]! - stops[first]!);
  const start = first - stops[first]! * span;
  const finish = start + span;
  if (!(start >= 0 && finish <= last && span > 0)) return null;
  // Don't linearize an unrelated animation on the same element. SDK samples round to 4 decimals.
  if (stops.some((v, i) => Math.abs(v - Math.max(0, Math.min(1, (i - start) / span))) > 0.00011)) return null;
  return [0, start / last, finish / last, 1];
}

const round = (value: number) => Math.round(value * 1e4) / 1e4;

export const mixNumber: Mix = (from, to) => (amount) => String(round(+from + (+to - +from) * amount));

const parseTranslate = (value: string) => {
  const match = /^(-?[\d.]+)(?:px)?(?: (-?[\d.]+)(?:px)?)?$/.exec(value);
  return match && ([Number(match[1]), Number(match[2] ?? 0)] as const);
};

const interrupted = new WeakMap<HTMLElement, readonly [number, number]>();

/** Button, Escape and outside closes start a spring in the SDK root's
 * layout effect. An interrupted entry has to continue from its actual position. */
export function expectExit(
  el: HTMLElement,
  overlay: HTMLElement | null,
  parents: readonly { current: HTMLElement | null }[],
  customPhysics: boolean,
) {
  const opening = activeTravel(el);
  closing.add(el);
  // The SDK starts travel first, then creates the effects in the same commit.
  queueMicrotask(() => {
    if (closing.delete(el) || customPhysics || el.hasAttribute('data-open') || activeTravel(el) === opening) return;
    alignRelease(el, overlay, parents, 'close');
  });
  if (el.dataset.driver !== 'pointer') return;
  if ((opening?.effect as KeyframeEffect | null)?.getKeyframes?.()[0]?.translate === undefined) return;
  const position = parseTranslate(getComputedStyle(el).translate);
  if (!position) return;
  interrupted.set(el, position);
  queueMicrotask(() => interrupted.delete(el));
}

/**
 * Rise from the screen edge. Starting at the SDK's parked position looks like an opening delay.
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
  parents: readonly { current: HTMLElement | null }[],
  mode: 'default' | 'preserve' | 'settle' | 'close',
) {
  const view = content.ownerDocument.defaultView;
  if (!view || (mode !== 'close' && content.dataset.driver !== 'pointer')) return;
  const waiting = (a: Animation) =>
    a.playState === 'paused' && a.startTime === null && a.currentTime === 0 && a.pending;
  const slide = activeTravel(content);
  if (!slide || (!waiting(slide) && (mode === 'settle' || slide.playState !== 'running'))) return;
  const start = slide.startTime;
  const duration = Number(slide.effect!.getComputedTiming().endTime);
  const wrapper = content.ownerDocument.querySelector(WRAPPER_SELECTOR);
  // A paused batch has no start time. Match the SDK's effect properties
  // and duration so unrelated animations remain paused.
  const paused = waiting(slide);
  const release = [
    ...(content.getAnimations?.() ?? []),
    ...((overlay ?? content.parentElement)?.getAnimations() ?? []),
    ...(wrapper?.getAnimations() ?? []),
    ...parents.flatMap(({ current }) => current?.getAnimations() ?? []),
  ].filter(
    (a) =>
      a === slide ||
      ((paused ? waiting(a) : start !== null && a.startTime === start && a.playState === 'running') &&
        a.effect?.getComputedTiming().endTime === duration &&
        isSheetEffect(a)),
  );
  // A snap or a return to rest stays mounted. Only restart a spring
  // stranded at zero, preserving the SDK's timing for normal settles.
  if (mode === 'settle') {
    for (const animation of release) animation.play();
    return;
  }
  if (mode !== 'preserve') fitExit(content, slide, release, duration);
  // Button, outside and Escape closes already run on the document clock.
  if (mode === 'close') return;
  // Restoring focus can take longer than a frame. A stale release clock
  // then skips the first part of the spring, especially for fast flicks.
  queueMicrotask(() => {
    if (activeTravel(content) !== slide) return;
    const frame = Number(content.ownerDocument.timeline.currentTime);
    const headStart = 6;
    const startAt = Math.max(frame, view.performance.now() - headStart);
    // If the commit missed a frame, hold the first sample with backwards
    // fill until paint. Pausing here can leave a frozen layer on WebKit.
    const missed = startAt - frame > 17;
    for (const animation of release) {
      if (animation.playState === 'paused') animation.play();
      if (animation.playState === 'running') animation.startTime = missed ? startAt + duration : startAt;
    }
    if (missed) {
      view.requestAnimationFrame((time) => {
        if (activeTravel(content) !== slide) return;
        for (const animation of release) {
          if (animation.playState === 'running') animation.startTime = time - headStart;
        }
      });
    }
  });
  holdUntilDone(content, slide, duration);
}

function isSheetEffect(animation: Animation) {
  const frame = (animation.effect as KeyframeEffect | null)?.getKeyframes?.()[0];
  return (
    !!frame &&
    Object.keys(frame).some((key) => key.startsWith('--drawer-') || key.startsWith('--vaul-page-') || key === 'opacity')
  );
}

/**
 * Aim the spring at the visible edge. The SDK still parks the sheet beyond
 * the toolbar on completion. Including that extra distance in the spring
 * makes a short drawer disappear before it has a chance to slow down.
 */
function fitExit(content: HTMLElement, slide: Animation, release: Animation[], duration: number) {
  const effect = slide.effect as KeyframeEffect;
  const frames = effect.getKeyframes();
  if (frames.length < 3 || !duration || !frames[0]!.translate) return;
  // The native viewport always scrolls along local Y, even when rotated.
  const native = content.dataset.driver === 'scroll-snap';
  const side = native ? 'bottom' : content.dataset.vaulDrawerDirection;
  const horizontal = side === 'left' || side === 'right';
  const sign = side === 'left' || side === 'top' ? -1 : 1;
  const offsets = frames.map(({ translate }) => {
    const point = parseTranslate(String(translate));
    return point ? sign * point[horizontal ? 0 : 1] : NaN;
  });
  if (offsets.some(Number.isNaN)) return;
  const style = getComputedStyle(content);
  const gap = native ? -parseFloat(style.marginTop) : parseFloat(style.getPropertyValue('margin-' + side));
  const bleed = (side === 'bottom' ? TOOLBAR_BLEED : 32) - (gap || 0);
  const edge = offsets.at(-1)! - bleed;
  if (bleed <= 0 || offsets[0]! >= edge) return;

  // A spring is linear in displacement and velocity. Subtract the excess
  // distance's zero-velocity spring to preserve the velocity at finger-up.
  const interval = duration / (frames.length - 1);
  const velocity = (4 * offsets[1]! - offsets[2]! - 3 * offsets[0]!) / (2 * interval);
  const physics = sheetPhysics.ios;
  const damping = Math.abs(velocity) >= physics.minFlingVelocity ? physics.momentumDampingRatio : physics.dampingRatio;
  const extra = solveSpring(physics.response, damping, bleed, 0);
  // Find the matching point on each SDK curve, including partial snap
  // points where the dimming and the page scale have different ranges.
  let index = 1;
  const times: number[] = [];
  const translate = offsets.map((position, i) => {
    const target = i === offsets.length - 1 ? edge : Math.min(edge, position - bleed + extra.position(i * interval));
    while (index < offsets.length - 1 && offsets[index]! < target) index++;
    const before = offsets[index - 1]!;
    const part = (target - before) / (offsets[index]! - before || 1);
    times.push(Math.max(0, (index - 1 + part) / (offsets.length - 1)));
    const value = round(sign * target) + 'px';
    return horizontal ? value + ' 0' : '0 ' + value;
  });
  effect.setKeyframes({ translate });
  const easing = `linear(${times.map(round).join(',')})`;
  for (const animation of release) {
    if (animation !== slide) followExit(animation.effect as KeyframeEffect, times, easing);
  }
}

/** Keep sampled opacity and page scale as plain keyframes for WebKit. */
function followExit(effect: KeyframeEffect, times: number[], timing: string) {
  const frames = effect.getKeyframes();
  const easing = effect.getTiming().easing;
  if (frames.length === 2 && easing?.startsWith('linear(')) {
    // The SDK puts the progress curve on the timing of its CSS variables.
    frames[0]!.easing = easing;
    effect.setKeyframes(frames);
    effect.updateTiming({ easing: timing });
    return;
  }
  const property = frames[0]?.opacity !== undefined ? 'opacity' : '--vaul-page-expand';
  if (frames.length < 3 || frames[0]?.[property] === undefined || easing !== 'linear') return;
  const samples = times.map((time) => {
    const at = time * (frames.length - 1);
    const i = Math.min(Math.floor(at), frames.length - 2);
    const from = Number(frames[i]![property]);
    return round(from + (Number(frames[i + 1]![property]) - from) * (at - i));
  });
  effect.setKeyframes({ [property]: samples });
}
