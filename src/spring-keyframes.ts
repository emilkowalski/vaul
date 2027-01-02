import { solveSpring } from '@ui-sdk/core/gesture';
import { sheetPhysics } from '@ui-sdk/core/drawer';
import { isIOS, snapMarkers, snapshotStyles, viewportOf } from './dom';
import { OVERSCROLL_ROOM, TOOLBAR_BLEED, WRAPPER_SELECTOR } from './constants';

/**
 * UI SDK animates its springs as `linear(…)` easings, which Safari only runs on the main thread,
 * where an opening drawer competes with React mounting it. The same curve written out as
 * keyframes runs on the compositor, so this rewrites an element's animations that way.
 */

/** For an animation's two values, the value at each point between them, or `null` to leave it be. */
type Mix = (from: string, to: string, onRise?: () => void) => ((amount: number, index: number) => string) | null;

// Keep track of the SDK's own travel and reduced-motion fade. A caller's
// animation can outlive the drawer or be paused on the very same frame.
// The SDK cancels the previous spring before starting another. Looking
// up even one element's animations can flush all pending styles on touch.
const FRAME = 16;

const travel = new WeakMap<HTMLElement, Animation>();

export function activeTravel(el: HTMLElement) {
  const motion = travel.get(el);
  return motion && (motion.playState === 'running' || motion.playState === 'paused') ? motion : null;
}

/** Whether a close requested by the app has its own physics. */
const closing = new WeakMap<HTMLElement, boolean>();

/**
 * A spring that replaces another only gets to the screen two or three frames later. Until then the
 * browser plays on the one that's gone. So the new one begins with that many of its samples, rather
 * than going back to where the drawer was, and isn't held until it's painted like others are.
 */
const SAMPLE = 1000 / 120;
const LEAD = 4 * SAMPLE;

/**
 * Where a drawer was headed for the next few frames, and how fast, when its spring was replaced by
 * another: its content grew while it was opening, it was closed, or opened again. UI SDK goes by the
 * curve it wrote itself, which is behind the one that's shown (see `mixTranslate`), and starts over
 * from a standstill, or from below the screen.
 */
const replaced = new WeakMap<
  HTMLElement,
  { ahead: (after: number) => number; hidden: number; scroll: number; time: number }
>();

/** Where such a drawer is just out of sight, as it isn't where its spring starts or ends. */
const hiddenAt = new WeakMap<HTMLElement, number>();

/**
 * How much of its way a drawer that turned around has left, `after` so many ms, while its spring is
 * being created. The overlay and the page go along with it. By UI SDK's curve they'd be done sooner.
 */
let turning: ((after: number) => number) | null = null;

/** When the spring began that one on a drawer, its overlay or the page goes on from. */
const continued = new WeakMap<Animation, number>();
const continuing = new WeakMap<HTMLElement, number>();

/**
 * What an animation that's being replaced shows from now on, by the values that were written out for
 * it. One that's on its way out may still wait for its first frame (see `startOnPaint`). But UI SDK
 * starts an opening spring over before it's first painted, and that isn't one to go on from.
 */
function shownBy(animation: Animation, values: number[], leaving: boolean) {
  if (animation.playState !== 'running' || values.length < 3 || !values.every(Number.isFinite)) return null;
  const step = Number(animation.effect!.getTiming().duration) / (values.length - 1);
  const rate = animation.playbackRate;
  if (rate && animation.startTime === null) return null;
  const at = rate ? (performance.now() - Number(animation.startTime)) * rate : Number(animation.currentTime);
  if (at <= SAMPLE && !leaving && !continued.has(animation)) return null;
  return (after: number) => {
    const sample = Math.max(0, at + after * rate) / step;
    const index = Math.min(values.length - 2, Math.floor(sample));
    return values[index]! + (values[index + 1]! - values[index]!) * Math.min(1, sample - index);
  };
}

/** Native viewports always move along local Y, even when rotated. Positive is toward closed. */
function travelAxis(el: HTMLElement) {
  const native = el.dataset.driver === 'scroll-snap';
  const side = native ? 'bottom' : el.dataset.vaulDrawerDirection;
  const index = side === 'left' || side === 'right' ? 0 : 1;
  const sign = side === 'left' || side === 'top' ? -1 : 1;
  return {
    side,
    size: () => (index ? el.offsetHeight : el.offsetWidth),
    gap: () => {
      const style = getComputedStyle(el);
      return (native ? -parseFloat(style.marginTop) : parseFloat(style.getPropertyValue('margin-' + side))) || 0;
    },
    offset: (translate: unknown) => sign * (parseTranslate(String(translate))?.[index] ?? NaN),
    translate: (distance: number) => {
      const px = round(sign * distance) + 'px';
      return index ? '0px ' + px : px + ' 0px';
    },
  };
}

/** A catch reaches the screen about three frames after the touch. */
export function catchUp(sheet: HTMLElement, animation: Animation) {
  const { offset } = travelAxis(sheet);
  const values = (animation.effect as KeyframeEffect).getKeyframes().map((frame) => offset(frame.translate));
  const ahead = shownBy(animation, values, false);
  if (!ahead) return 0;
  const now = offset(getComputedStyle(sheet).translate);
  return Number.isFinite(now) ? ahead(3 * SAMPLE) - now : 0;
}

function rememberOnCancel(el: HTMLElement, animation: Animation) {
  const native = el.dataset.driver === 'scroll-snap';
  const exit = closing.get(el) === false;
  const cancel = animation.cancel;
  // Where it's headed. By the time it's replaced, growing content may have had the browser scroll on.
  // UI SDK starts an opening spring, then replaces it in one go. Reading this in between would have
  // Safari lay out, and show the first frames of a spring that's gone before the one that stays.
  let scroll = 0;
  if (native) {
    queueMicrotask(() => {
      if (activeTravel(el) === animation) scroll = viewportOf(el)?.scrollTop ?? 0;
    });
  }
  animation.cancel = function () {
    // The pointer driver already handles ordinary changes of snap point and drag releases.
    if (!native && !exit && closing.get(el) !== false) return cancel.call(animation);
    const { offset } = travelAxis(el);
    const ways = (animation.effect as KeyframeEffect).getKeyframes().map((frame) => offset(frame.translate));
    const ahead = shownBy(animation, ways, ways[0]! < ways[ways.length - 1]!);
    if (ahead) {
      const previous = continued.has(animation) ? hiddenAt.get(el) : undefined;
      const hidden = previous ?? Math.max(ways[0]!, ways[ways.length - 1]!);
      replaced.set(el, { ahead, hidden, scroll, time: performance.now() });
      queueMicrotask(() => replaced.delete(el));
    }
    cancel.call(animation);
  };
}

/**
 * Where an overlay's opacity or a variable was headed for those same frames. Opened again, UI SDK has
 * them start from nothing.
 */
const numbers = new WeakMap<HTMLElement, Map<string, { ahead: (after: number) => number; time: number }>>();

function rememberNumber(el: HTMLElement, property: string, animation: Animation) {
  const cancel = animation.cancel;
  animation.cancel = function () {
    const values = (animation.effect as KeyframeEffect).getKeyframes().map((frame) => Number(frame[property]));
    const ahead = shownBy(animation, values, values[0]! > values[values.length - 1]!);
    if (ahead) {
      const own = numbers.get(el) ?? new Map<string, { ahead: typeof ahead; time: number }>();
      numbers.set(el, own.set(property, { ahead, time: performance.now() }));
      queueMicrotask(() => own.delete(property));
    }
    cancel.call(animation);
  };
}

/** The same curve, but it goes on from there. */
function goOn(
  el: HTMLElement,
  keyframes: Parameters<HTMLElement['animate']>[0],
  options: KeyframeAnimationOptions,
): KeyframeAnimationOptions {
  const [property, ...others] = keyframes && !Array.isArray(keyframes) ? Object.keys(keyframes) : [];
  const last = property && !others.length ? numbers.get(el)?.get(property) : undefined;
  const stops = stopsOf(options.easing);
  if (!property || !last || !stops || stops.some(Number.isNaN)) return options;
  const values = (keyframes as Record<string, unknown>)[property];
  if (!Array.isArray(values) || values.length !== 2) return options;
  const [zero, one] = values.map(Number) as [number, number];
  const step = Number(options.duration) / (stops.length - 1);
  const lead = Math.ceil(LEAD / step);
  const from = stops[0]!;
  const to = stops[stops.length - 1]!;
  const ahead = (index: number) => (last.ahead(index * step) - zero) / (one - zero);
  const scale = (ahead(lead) - to) / (from - to);
  if (!Number.isFinite(scale) || stops.length <= lead) return options;
  continuing.set(el, last.time);
  const left = turning;
  const remaining = left?.(lead * step);
  const on = stops.map((_, index) => {
    if (index <= lead) return ahead(index);
    if (index === stops.length - 1) return to;
    if (left && remaining) return to + (ahead(lead) - to) * (left(index * step) / remaining);
    return to + (stops[index - lead]! - to) * scale;
  });
  return { ...options, easing: `linear(${on.map(round).join(', ')})` };
}

/**
 * Drawers Vaul itself is moving to a snap point (see `follow-finger.ts`), with a way to stop that and
 * learn how far they had left. UI SDK takes them to be there already.
 */
export const handOver = new WeakMap<HTMLElement, () => number>();

/**
 * How far along an opening drawer is, as it's shown, while its spring is being created. UI SDK
 * starts the effects of a spring in the same task, after the drawer's own animation.
 */
let rising: { duration: unknown; stops: number[] } | null = null;

/**
 * The drawers below step back along with one that rises from the screen's edge. UI SDK holds them
 * for as long as it thinks the drawer is still below it, which leaves them two frames behind.
 */
function riseAlong(
  keyframes: Parameters<HTMLElement['animate']>[0],
  options: Parameters<HTMLElement['animate']>[1],
): typeof options {
  if (!rising || !keyframes || Array.isArray(keyframes) || typeof options !== 'object') return options;
  if (
    options.duration !== rising.duration ||
    !/^--(drawer-stack|vaul-page-scale)/.test(Object.keys(keyframes)[0] ?? '')
  )
    return options;
  const last = Number(/([\d.]+)\)$/.exec(options.easing ?? '')?.[1]);
  if (Number.isNaN(last)) return options;
  return { ...options, easing: `linear(${rising.stops.map((stop) => round(stop * last)).join(', ')})` };
}

/**
 * UI SDK holds an opening drawer until its first frame is out, then has it start at once. Safari's
 * compositor only has it a frame or two later, by when it would set off with a jump. It starts a
 * frame on instead, along with its overlay and the page behind it. One that goes on from another
 * doesn't wait at all.
 */
function startLate(animation: Animation, since?: number) {
  const pause = animation.pause;
  animation.pause = function () {
    delete (animation as { pause?: unknown }).pause;
    const { get, set } = Object.getOwnPropertyDescriptor(Animation.prototype, 'startTime')!;
    if (since === undefined) pause.call(animation);
    else set!.call(animation, since);
    Object.defineProperty(animation, 'startTime', {
      configurable: true,
      get,
      set(time: CSSNumberish | null) {
        delete (animation as { startTime?: unknown }).startTime;
        if (since !== undefined) return;
        set!.call(animation, typeof time === 'number' && animation.playState === 'paused' ? time + FRAME : time);
      },
    });
  };
}

/** The points of a `linear(…)` easing. */
const stopsOf = (easing: string | undefined) =>
  /^linear\((.*)\)$/
    .exec(easing ?? '')?.[1]
    ?.split(',')
    .map(Number);

const variableOf = (keyframes: Parameters<HTMLElement['animate']>[0]) => {
  const [key, ...others] = keyframes && !Array.isArray(keyframes) ? Object.keys(keyframes) : [];
  return key && !others.length && /^--(drawer-|vaul-page-)/.test(key) ? key : null;
};

/**
 * Safari animates a variable on the main thread, where a closing drawer also has React at work. The
 * page and the drawers below would stand still meanwhile, then jump, as the one on top slides away
 * on the compositor. So an animation of theirs also gets the transform that comes of it. Not one
 * that follows a scroll: WebKit can crash on accelerated transforms from different timelines.
 *
 * Nor does it run a `linear(…)` easing there, so the curve is written out as keyframes. That goes for
 * the other variables too: Safari spells out the whole easing each time it needs to know where the
 * drawer is, which with VoiceOver on is for every element in it, and takes half a second.
 */
function onCompositor(
  el: HTMLElement,
  variable: string,
  keyframes: Parameters<HTMLElement['animate']>[0],
  options: Parameters<HTMLElement['animate']>[1],
): [PropertyIndexedKeyframes, KeyframeAnimationOptions] | null {
  // Without an easing it's one UI SDK seeks by hand, then writes what it shows into the styles.
  if (typeof options !== 'object' || !options.easing) return null;
  const values = (keyframes as Record<string, unknown>)[variable];
  if (!Array.isArray(values) || values.length < 2) return null;
  if ('timeline' in options) {
    const offset = values.length === 2 && scrollOffsets(stopsOf(options.easing) ?? []);
    if (!offset) return null;
    return [
      { [variable]: [values[0], values[0], values[1], values[1]], offset },
      { ...options, easing: 'linear' },
    ];
  }
  const from = Number(values[0]);
  const to = Number(values[values.length - 1]);
  const stops = values.length === 2 && stopsOf(options.easing);
  const amounts = stops || values.map((value) => (Number(value) - from) / (to - from));
  if (!amounts.every(Number.isFinite)) return null;
  return [
    { [variable]: amounts.map(mixNumber(String(from), String(to))!), ...moves(el, variable, from, to, amounts) },
    stops ? { ...options, easing: 'linear' } : options,
  ];
}

/** Read rather than worked out, since an app can have a transform of its own follow the variable. */
function moves(el: HTMLElement, variable: string, from: number, to: number, amounts: number[]) {
  const moved: PropertyIndexedKeyframes = {};
  if (!/stack$|^--vaul-page-/.test(variable)) return moved;
  const restore = snapshotStyles(el, [variable]);
  const [start, end] = [from, to].map((value) => {
    el.style.setProperty(variable, String(value), 'important');
    const { transform, scale } = getComputedStyle(el);
    return { transform, scale };
  });
  // Safari doesn't replace an important variable with one that isn't.
  el.style.removeProperty(variable);
  restore();
  for (const property of ['transform', 'scale'] as const) {
    const mix = start![property] !== end![property] && mixNumbers(start![property], end![property]);
    if (mix) moved[property] = amounts.map(mix);
  }
  return moved;
}

/**
 * UI SDK keeps variables on the drawer that say how far open it is. They don't inherit, so only the
 * drawer's own styles can read them, and without snap points they tell those nothing but that it's
 * opening or closing. Animating them has the page draw every frame of that on the main thread, next
 * to a drawer that moves on the compositor. They go to their final value at once instead.
 */
export const isIdleVariable = (el: HTMLElement, variable: string) =>
  el.dataset.vaulSnapPoints !== 'true' &&
  el.hasAttribute('data-vaul-drawer') &&
  /^--drawer-(progress|dim|expand)$/.test(variable);

/** Animations of theirs, which UI SDK still starts and waits for, but that do nothing. */
const idle = new WeakSet<Animation>();

const latest = new WeakMap<HTMLElement, Map<string, Animation>>();

/**
 * When drawers close one right after another, each moves the ones below them both. The last one
 * decides what the variable is, so the transform has to be its as well.
 */
function yieldMoves(el: HTMLElement, variable: string) {
  const effect = latest.get(el)?.get(variable)?.effect as KeyframeEffect | undefined;
  const frames = effect?.getKeyframes() ?? [];
  if (!frames[0]?.transform && !frames[0]?.scale) return;
  effect!.setKeyframes({ [variable]: frames.map((frame) => String(frame[variable])) });
}

export function holdUntilDone(el: HTMLElement, motion: Animation, duration: number) {
  // The SDK only waits for animations starting on the current frame. The
  // spring's explicit startTime may already be behind the document clock.
  const hold = el.animate(null, { duration });
  const release = () => hold.cancel();
  motion.finished.then(release, release);
}

/**
 * How much of the scroll range the highest stop is at, in percent. A drawer that's taller than it, or
 * that stretches as it's scrolled, goes further, but UI SDK's effects end there. Never in px: Safari then draws them at
 * the wrong point of the scroll, though it reports the right values.
 */
function lastStop(host: HTMLElement) {
  const top = parseFloat(snapMarkers(host).pop()?.style.top ?? '');
  const range = host.scrollHeight - host.clientHeight;
  return range > top + OVERSCROLL_ROOM + 1 ? (top / range) * 100 : 100;
}

/**
 * Safari keeps the scroll range it had while the drawer was moved, as it opens or springs back, until
 * something is laid out. That's what marks the end of the range here, as the drawer itself would be
 * painted again.
 */
export function layOutRange(host: HTMLElement) {
  const end = host.lastElementChild;
  if (!(end instanceof HTMLElement)) return;
  const { top } = end.style;
  end.style.top = `${parseFloat(top) + 1}px`;
  void host.scrollHeight;
  end.style.top = top;
}

const ranged = new WeakSet<Animation>();
const laidOut = new WeakSet<AnimationTimeline>();
const fitRange = (animation: Animation, host: HTMLElement) => {
  // With the range it had before, what follows the scroll would only start to further into a drag.
  if (isIOS() && !laidOut.has(animation.timeline!)) {
    laidOut.add(animation.timeline!);
    layOutRange(host);
  }
  (animation as Animation & { rangeEnd: string }).rangeEnd = `calc(${lastStop(host)}% + ${OVERSCROLL_ROOM}px)`;
};

/** UI SDK creates its effects along with the scroll range, before Vaul gets to change that. */
export function refitRanges(host: HTMLElement) {
  for (const animation of host.ownerDocument.getAnimations()) {
    if (ranged.has(animation) && (animation.timeline as { source?: Element } | null)?.source === host)
      fitRange(animation, host);
  }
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
    const timed = typeof options === 'object' && !('timeline' in options);
    const named = variableOf(keyframes);
    if (typeof options === 'object' && timed && numbers.has(this) && (named || property === 'opacity'))
      options = goOn(this, keyframes, options);
    const rewritten = rewrite(keyframes, options, property, mix);
    const args = rewritten ?? ([keyframes, riseAlong(keyframes, options)] as const);
    if (named && timed && isIdleVariable(this, named)) {
      const animation = animate.call(this, null, options);
      idle.add(animation);
      if (isIOS()) startLate(animation);
      return animation;
    }
    const variable = isIOS() && variableOf(args[0]);
    if (variable) yieldMoves(this, variable);
    const animation = animate.call(this, ...((variable && onCompositor(this, variable, ...args)) || args));
    const since = continuing.get(this);
    continuing.delete(this);
    if (since !== undefined) continued.set(animation, since);
    if (timed && ((isIOS() && (rewritten || named)) || since !== undefined)) startLate(animation, since);
    const counted = named ?? (property === 'opacity' && rewritten ? property : null);
    if (timed && counted) rememberNumber(this, counted, animation);
    if (variable) latest.set(this, (latest.get(this) ?? new Map<string, Animation>()).set(variable, animation));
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
      ranged.add(animation);
      fitRange(animation, source as HTMLElement);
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
      if (rewritten) rememberOnCancel(this, animation);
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
  const stops = stopsOf(options.easing);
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
  const at = mix(String(values[0]), String(values[1]), () => {
    rising = { duration: options.duration, stops };
    queueMicrotask(() => {
      rising = null;
    });
  });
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
  if (stops.length < 3 || first < 1 || stops[last] !== 1) return null;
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

/** Two values that differ only in their numbers, like the matrices of two transforms. */
const mixNumbers: Mix = (from, to) => {
  const number = /-?\d*\.?\d+(?:e[+-]?\d+)?/g;
  const ends = to.match(number)?.map(Number);
  if (!ends || from.replace(number, '') !== to.replace(number, '')) return null;
  return (amount) => {
    let index = 0;
    return from.replace(number, (value) => {
      const mixed = +value + (ends[index++]! - +value) * amount;
      return String(Math.round(mixed * 1e6) / 1e6);
    });
  };
};

const parseTranslate = (value: string) => {
  const match = /^(-?[\d.]+)(?:px)?(?: (-?[\d.]+)(?:px)?)?$/.exec(value);
  return match && ([Number(match[1]), Number(match[2] ?? 0)] as const);
};

const interrupted = new WeakMap<HTMLElement, string>();

/** Button, Escape and outside closes start a spring in the SDK root's
 * layout effect. An interrupted entry has to continue from its actual position. */
export function expectExit(
  el: HTMLElement,
  overlay: HTMLElement | null,
  parents: readonly { current: HTMLElement | null }[],
  customPhysics: boolean,
) {
  // When the page gets its scrollbar back, WebKit can crash resizing an overlay that still
  // follows the drawer's scroll. End that effect before the SDK unlocks the page.
  if (el.dataset.driver === 'scroll-snap') {
    for (const animation of overlay?.getAnimations() ?? []) {
      if (ranged.has(animation)) animation.cancel();
    }
  }
  const opening = activeTravel(el);
  closing.set(el, customPhysics);
  // The SDK starts travel first, then creates the effects in the same commit.
  queueMicrotask(() => {
    if (closing.delete(el) || customPhysics || el.hasAttribute('data-open') || activeTravel(el) === opening) return;
    alignRelease(el, overlay, parents, 'close');
  });
  if (el.dataset.driver !== 'pointer') return;
  if ((opening?.effect as KeyframeEffect | null)?.getKeyframes?.()[0]?.translate === undefined) return;
  const position = getComputedStyle(el).translate;
  if (!parseTranslate(position)) return;
  interrupted.set(el, position);
  queueMicrotask(() => interrupted.delete(el));
}

const risen = new WeakMap<HTMLElement, { from: number; to: number }>();

/**
 * The gap below a floating drawer is only known once UI SDK has made its opening spring. Without it
 * the drawer would start that much too far up, and be seen standing there before it moves.
 */
export function riseFromGap(content: HTMLElement) {
  const el = content.closest<HTMLElement>('[data-vaul-axis]') ?? content;
  const rise = risen.get(el);
  const slide = activeTravel(el);
  risen.delete(el);
  if (!rise || !slide || slide.playState !== 'paused' || rise.from <= rise.to) return;
  const { gap, size, offset, translate } = travelAxis(el);
  const scale = (size() + gap() - rise.to) / (rise.from - rise.to);
  if (!(scale > 1)) return;
  const effect = slide.effect as KeyframeEffect;
  const points = effect.getKeyframes().map((frame) => offset(frame.translate));
  if (!points.every(Number.isFinite)) return;
  effect.setKeyframes({ translate: points.map((point) => translate(rise.to + (point - rise.to) * scale)) });
}

/**
 * Rise from the screen edge. Starting at the SDK's parked position looks like an opening delay.
 */
export function mixTranslate(el: HTMLElement): Mix {
  return (from, to, onRise) => {
    const { gap, size, offset, translate } = travelAxis(el);
    const start = offset(interrupted.get(el) ?? from);
    interrupted.delete(el);
    const target = offset(to);
    if (!Number.isFinite(start) || !Number.isFinite(target)) return null;
    const last = replaced.get(el);
    replaced.delete(el);
    if (last) {
      // It scrolled to where it's going now already, and is that much further from it.
      const shift = el.dataset.driver === 'scroll-snap' ? (viewportOf(el)?.scrollTop ?? 0) - last.scroll : 0;
      const from = last.ahead(LEAD) + shift;
      const speed = (last.ahead(LEAD + SAMPLE) - last.ahead(LEAD)) / SAMPLE;
      const { response, dampingRatio } = sheetPhysics.ios;
      const spring = solveSpring(response, dampingRatio, from - target, speed);
      continuing.set(el, last.time);
      const at = (time: number) => (time <= LEAD ? last.ahead(time) + shift : target + spring.position(time - LEAD));
      const hidden = last.hidden + shift;
      hiddenAt.set(el, hidden);
      const until = from < target ? Math.min(hidden, target) : target;
      const way = until - from;
      turning = Math.abs(way) < 1 ? null : (time) => Math.max(0, (until - at(time)) / way);
      queueMicrotask(() => {
        turning = null;
      });
      return (amount, index) => translate(amount === 1 ? target : at(index * SAMPLE));
    }
    turning = null;
    let distance = start + (handOver.get(el)?.() ?? 0);
    if (target < distance && !el.hasAttribute('data-dragging')) {
      const edge = Math.max(target, size() + gap());
      if (edge < distance) {
        distance = edge;
        risen.set(el, { from: edge, to: target });
        onRise?.();
      }
    }
    return (amount) => translate(distance + (target - distance) * amount);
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
  if (mode === 'close') {
    if (isIOS()) startOnPaint(content, slide, release);
    return;
  }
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

/**
 * The frame a drawer closes in is a long one. Safari repaints the whole page as it stops being inert,
 * and stalls while it puts the keyboard away. The way out would be well under way by the time it's
 * first painted, so it starts once that frame is out. Raised onto the keyboard, the drawer has further
 * to go as well, and comes down along the same curve.
 */
function startOnPaint(content: HTMLElement, slide: Animation, release: Animation[]) {
  const view = content.ownerDocument.defaultView!;
  const host = viewportOf(content);
  const start = Number(slide.startTime);
  const descent = host?.getAnimations?.().find((animation) => animation.id === 'vaul-keyboard');
  if (descent) {
    const effect = slide.effect as KeyframeEffect;
    const points = effect.getKeyframes().map((frame) => parseTranslate(String(frame.translate))?.[1]);
    const from = points[0];
    const to = points.at(-1);
    const lift = parseTranslate(getComputedStyle(host!).translate)?.[1];
    if (from !== undefined && to !== undefined && lift && lift < 0 && to > from) {
      // Keep the lift on the drawer. Reopening cancels the viewport's animation and needs the
      // whole distance back, including what was still above the keyboard.
      descent.cancel();
      const scale = (to - from - lift) / (to - from);
      effect.setKeyframes({ translate: points.map((y) => `0px ${round(to + ((y ?? to) - to) * scale)}px`) });
      const duration = Number(effect.getTiming().duration) * scale;
      for (const animation of release) animation.effect!.updateTiming({ duration });
      fillBelow(content, slide);
    }
  }
  const startAt = (time: number) => {
    if (activeTravel(content) !== slide) return;
    for (const animation of release) {
      if (animation.playState !== 'running') continue;
      // Up to Safari 26, an effect that was held, or moved to another start, has lost its place on the
      // compositor for good: the drawer would leave at half the screen's rate. A copy gets its own.
      animation.effect = new KeyframeEffect(animation.effect as KeyframeEffect);
      animation.startTime = Math.max(start, time);
    }
  };
  // It's moving already, and goes on from where it was when the one before it ended.
  const since = continued.get(slide);
  if (since !== undefined) {
    for (const animation of release) if (animation.playState === 'running') animation.startTime = since;
    return;
  }
  // The long frame comes after the first callback. Hold the drawer where it starts until then.
  for (const animation of release) animation.playbackRate = 0;
  view.requestAnimationFrame(() => {
    view.requestAnimationFrame((time) => {
      for (const animation of release) animation.playbackRate = 1;
      // The compositor has it a frame from now. Started any sooner, it sets off with a jump.
      startAt(time + FRAME);
    });
  });
}

/** The keyboard is gone before the drawer is. Its background covers what would show in between. */
function fillBelow(content: HTMLElement, slide: Animation) {
  const restore = snapshotStyles(content, ['--vaul-overscroll-fill']);
  content.style.setProperty('--vaul-overscroll-fill', getComputedStyle(content).backgroundColor);
  content.dataset.vaulFillBelow = '';
  const done = () => {
    // Reopened while still raised, it can have a gap below it on the way back too.
    const next = activeTravel(content);
    if (next && next !== slide) {
      slide = next;
      next.finished.then(done, done);
      return;
    }
    restore();
    delete content.dataset.vaulFillBelow;
  };
  slide.finished.then(done, done);
}

function isSheetEffect(animation: Animation) {
  if (idle.has(animation)) return true;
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
  const { side, gap, offset, translate: along } = travelAxis(content);
  // Safari paints the page on behind its floating toolbar, and the drawer with it. Slowing down at
  // the toolbar's top edge would leave a strip of it there until it's unmounted, which the keyboard
  // uncovers as it closes. UI SDK's own way out ends below all of that.
  const toolbar = content.dataset.vaulDrawerDirection === 'bottom' && paintsBehindToolbar(content);
  const offsets = frames.map(({ translate }) => offset(translate));
  if (offsets.some(Number.isNaN)) return;
  // A floating drawer can sit further in than the SDK parks it out. In that case the spring
  // needs to travel further, even on a phone without a toolbar.
  const bleed = (toolbar ? 0 : side === 'bottom' ? TOOLBAR_BLEED : 32) - gap();
  const edge = offsets.at(-1)! - bleed;
  if (!bleed || offsets[0]! >= edge) return;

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
    times.push(Math.min(1, Math.max(0, (index - 1 + part) / (offsets.length - 1))));
    return along(target);
  });
  effect.setKeyframes({ translate });
  const easing = `linear(${times.map(round).join(',')})`;
  for (const animation of release) {
    if (animation !== slide) followExit(animation.effect as KeyframeEffect, times, easing);
  }
}

/** Not as an installed app, which has no toolbar, nor in a `container`, which clips the drawer. */
export const paintsBehindToolbar = (content: HTMLElement) =>
  isIOS() &&
  !(navigator as Navigator & { standalone?: boolean }).standalone &&
  !viewportOf(content)?.hasAttribute('data-vaul-framed');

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
  if (frames.length < 3 || easing !== 'linear') return;
  const properties = Object.keys(frames[0]!).filter((key) => /^(opacity|transform|scale|--.*)$/.test(key));
  const samples = properties.map((property) => [
    property,
    times.map((time) => {
      const at = time * (frames.length - 1);
      const i = Math.min(Math.floor(at), frames.length - 2);
      const from = String(frames[i]![property]);
      return mixNumbers(from, String(frames[i + 1]![property]))?.(at - i, i) ?? from;
    }),
  ]);
  effect.setKeyframes(Object.fromEntries(samples));
}
