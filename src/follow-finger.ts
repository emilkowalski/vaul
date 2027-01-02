import { createVelocityTracker, projectDistance, rubberBand, solveSpring } from '@ui-sdk/core/gesture';
import { sheetPhysics } from '@ui-sdk/core/drawer';
import { closedAndStops, isIOS, snapMarkers, snapshotStyles, type eventGroup } from './dom';
import { OVERSCROLL_ROOM, RUBBER_BAND, RUBBER_BAND_DIMENSION, TOOLBAR_BLEED } from './constants';
import {
  activeTravel,
  handOver,
  holdUntilDone,
  isIdleVariable,
  layOutRange,
  paintsBehindToolbar,
} from './spring-keyframes';

/**
 * How a drawer is dragged on iOS. It's UI SDK's scroll-snap driver: the browser scrolls the drawer, at
 * the screen's full rate, which nothing moved from JavaScript gets in Safari. Only one thing moves
 * it at a time, as two that disagree for a frame show as a shift:
 *
 * - The browser only starts scrolling once the finger is on its way, and never makes that up. The
 *   drawer is moved over those first pixels here, and keeps that head start from then on.
 * - The scroll range goes on past the open position, where an animation that follows the scroll holds
 *   the drawer back (`lift`). Safari runs both on the compositor, in step, so stretching it is
 *   scrolling too.
 * - Let go of, the scroll jumps to where it's headed and the drawer springs there, with the
 *   speed it had: the spring UI SDK's pointer driver uses, on the compositor.
 * - Swiped away, it's the browser that slows it down, as it has to start the moment the finger
 *   lifts. Until a page hears of that the drawer coasts on, which a fast one doesn't come back from.
 *
 * What scrolls inside the drawer may take it along at its end. Only the release is Vaul's then.
 */

type Viewport = {
  host: HTMLElement;
  content: HTMLElement;
  view: Window & typeof globalThis;
  on: ReturnType<typeof eventGroup>['on'];
};

// Project screen coordinates onto the native viewport's scroll axis.
// The attached edge is always the positive end in viewport coordinates.
export function scrollAxis(content: HTMLElement) {
  const edge = content.dataset.vaulDrawerDirection;
  const horizontal = edge === 'left' || edge === 'right';
  const sign = edge === 'top' || edge === 'left' ? -1 : 1;
  return {
    along: (touch: Touch) => sign * (horizontal ? touch.clientX : touch.clientY),
    size: () => (horizontal ? content.offsetWidth : content.offsetHeight),
    position: () => {
      const box = content.getBoundingClientRect();
      return sign * (horizontal ? (sign > 0 ? box.left : box.right) : sign > 0 ? box.top : box.bottom);
    },
    horizontal,
  };
}

/** How far a finger goes, in px, before the browser takes it for a scroll. */
export const TOUCH_SLOP = 10;

/**
 * Whether a touch starting here leaves the drawer where it is: in something inside it that scrolls
 * along the way it moves, or where `touch-action` keeps the browser from panning it, like a text
 * field. Something that only scrolls the other way, like the content of a side drawer or a carousel
 * in a bottom one, doesn't keep it in place. Nor, going `down`, does something scrolled to its top.
 */
export function staysPut(target: EventTarget | null, content: HTMLElement, horizontal: boolean, down = false) {
  const view = content.ownerDocument.defaultView!;
  const scrolls = (overflow: string) => overflow === 'auto' || overflow === 'scroll';
  const pans = (action: string) =>
    action === 'auto' ||
    action === 'manipulation' ||
    (horizontal ? /pan-(x|left|right)/ : /pan-(y|up|down)/).test(action);
  for (let el = target instanceof Element ? target : null; el && el !== content; el = el.parentElement) {
    const style = view.getComputedStyle(el);
    if (
      horizontal
        ? scrolls(style.overflowX) && el.scrollWidth > el.clientWidth + 1
        : scrolls(style.overflowY) &&
          el.scrollHeight > el.clientHeight + 1 &&
          !(down && el.scrollTop <= 0 && style.overscrollBehaviorY === 'auto')
    )
      return true;
    if (!pans(style.touchAction)) return true;
  }
  return false;
}

/** How far ahead of its scroll a drawer is shown. */
export const leads = new WeakMap<HTMLElement, number>();

/** How far a flick from the highest stop carries, where that's not the SDK's default. */
export const projections = new WeakMap<HTMLElement, number>();

/** Where a release is headed, by the rule UI SDK's pointer driver uses. `velocity` is toward open. */
export function chooseStop(stops: number[], position: number, velocity: number, projection?: number) {
  const nearest = (to: number) =>
    stops.reduce((best, stop) => (Math.abs(stop - to) < Math.abs(best - to) ? stop : best));
  const { minFlingVelocity, projectionRate } = sheetPhysics.ios;
  if (Math.abs(velocity) < minFlingVelocity) return nearest(position);
  const target = nearest(position + (projection ? velocity * projection : projectDistance(velocity, projectionRate)));
  // A flick always gets at least as far as the next stop in its direction.
  if (velocity > 0) return target > position + 0.5 ? target : stops.find((stop) => stop > position + 0.5) ?? target;
  return target < position - 0.5 ? target : [...stops].reverse().find((stop) => stop < position - 0.5) ?? target;
}

/** How far the drawer moves for a finger `pull` px past its open position, and back. */
export const dampen = (pull: number) => rubberBand(pull, RUBBER_BAND_DIMENSION, RUBBER_BAND);
export const undampen = (travel: number) =>
  travel > 0
    ? (RUBBER_BAND_DIMENSION / RUBBER_BAND) * (1 / (1 - Math.min(travel / RUBBER_BAND_DIMENSION, 0.999)) - 1)
    : 0;
/** How much slower than the finger it moves there. */
const give = (pull: number) => (pull > 0 ? RUBBER_BAND / (1 + (pull * RUBBER_BAND) / RUBBER_BAND_DIMENSION) ** 2 : 1);

/** Things a finger is used for on their own, or that belong to a layer above the drawer. */
function isTaken(target: EventTarget | null, content: HTMLElement) {
  if (!(target instanceof Element) || !content.contains(target)) return true;
  const layer = target.closest('[popover]');
  if (layer && layer !== content && content.contains(layer)) return true;
  if (target.closest('input[type="range"], [data-vaul-no-drag]:not([data-vaul-no-drag="false"])')) return true;
  const field = target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])');
  if (field && field.contains((field.getRootNode() as Document | ShadowRoot).activeElement)) return true;
  // Moving the handles of a selection.
  const selection = content.ownerDocument.getSelection();
  return !!selection && !selection.isCollapsed && content.contains(selection.anchorNode);
}

/** What an animation that follows the drawer's scroll shows at any point of it. */
function sampler({ effect }: Animation) {
  const frames = (effect as KeyframeEffect).getKeyframes();
  const property = Object.keys(frames[0] ?? {}).find((key) => key === 'opacity' || key.startsWith('--'));
  if (!property) return null;
  const points = frames.map((frame) => [frame.computedOffset, Number(frame[property])] as const);
  if (points.some(([, value]) => Number.isNaN(value))) return null;
  const easing = /^linear\((.*)\)$/.exec(String(effect!.getTiming().easing))?.[1];
  const stops = easing?.split(',').map((stop) => parseFloat(stop));
  const at = (progress: number) => {
    let amount = progress;
    if (stops) {
      const index = Math.min(stops.length - 2, Math.floor(progress * (stops.length - 1)));
      const from = stops[index]!;
      amount = from + (stops[index + 1]! - from) * (progress * (stops.length - 1) - index);
    }
    const next = points.findIndex(([offset], index) => index > 0 && offset >= amount);
    const [end, to] = points[next < 0 ? points.length - 1 : next]!;
    const [start, from] = points[(next < 0 ? points.length : next) - 1]!;
    return end > start ? from + (to - from) * Math.min(1, (amount - start) / (end - start)) : to;
  };
  return { property, at };
}

/** How often the way to a stop is written out, in ms. */
const SAMPLE = 1000 / 120;
/** How far past open, in px, each keyframe of the stretch is. It bends most at the start. */
const STRETCH = [0, 2, 4, 7, 10, 14, 19, 25, 32, 40, 50, 64, 80, 100, 130, 170, 230, 300];
/** How many more times the finger moves before it's clear the browser won't scroll the drawer. */
const PATIENCE = 6;
/** How long, in ms, a finger that moves goes without a move at most, unless the page is busy. */
const SILENCE = 40;
/** Any further ahead, and some of the drawer would still be in view once it's scrolled out. */
const MAX_LEAD = TOOLBAR_BLEED - 10;
/** How far out of sight the browser aims when a drawer is swiped away. At the very edge it'd take long
 * to get there. Further by its lead, so that the overlay, which follows the scroll, is gone too. */
const BEYOND = 30;
/** How long it takes for a drawer that's let go of to be moved by the page, in ms. Measured on an
 * iPhone simulator: until then it coasts on. */
const UNTIL_PAINTED = 50;
/** How long it takes to make up for the browser starting later than expected, in ms. */
const CATCH_UP = 180;

/**
 * Safari 26.4 is the first to keep what follows the scroll in step with it, off the main thread.
 * There's no asking for that, so it's told by something else that came with it. Before, the drawer
 * scrolls natively and is stretched in `stretchPastOpen`. So it is on Android, whose fling can't
 * be stopped once it's under way.
 */
export const followsFinger = ({ host, view }: Viewport) =>
  isIOS() &&
  'ScrollTimeline' in view &&
  'onscrollend' in host &&
  view.CSS.supports('display', 'grid-lanes') &&
  !view.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The way from one position to another, as UI SDK's pointer driver springs there. */
function springTo(from: number, to: number, velocity: number, leaving: boolean) {
  const { response, dampingRatio, momentumDampingRatio, minFlingVelocity } = sheetPhysics.ios;
  const distance = from - to;
  let speed = velocity;
  let damping = Math.abs(velocity) >= minFlingVelocity ? momentumDampingRatio : dampingRatio;
  if (leaving) {
    // Any faster and it'd be gone within a frame or two of a quick flick. This is the most speed it
    // can have and still be slowing down all the way out.
    speed = Math.max(velocity, (-2 * Math.PI * Math.max(0, distance)) / (response * 1000));
    damping = dampingRatio;
  }
  const spring = solveSpring(response, damping, distance, speed);
  const resting = (time: number) => Math.abs(spring.position(time)) <= 0.5 && Math.abs(spring.velocity(time)) <= 0.02;
  let duration = SAMPLE;
  while (duration < 2000 && !resting(duration)) duration += SAMPLE;
  return { duration, at: (time: number) => (time >= duration ? to : to + spring.position(Math.max(0, time))) };
}

/** Whether it's so fast that it'd shoot past a stop `distance` px ahead, by more than a few px. */
function shootsPast(distance: number, speed: number) {
  const frequency = (2 * Math.PI) / (sheetPhysics.ios.response * 1000);
  // Going the other way, it only has to turn around.
  if (distance < 0) return false;
  const left = distance - speed * UNTIL_PAINTED;
  const excess = speed - frequency * left;
  if (left <= 0) return speed > 0;
  return excess > 0 && (excess / (Math.E * frequency)) * Math.exp((-frequency * left) / excess) > 6;
}

export function followFinger({ content, host, view, on }: Viewport) {
  const axis = scrollAxis(content);
  const sheet = content.closest<HTMLElement>('[data-vaul-axis]') ?? content;
  const hasStops = content.dataset.vaulSnapPoints === 'true';
  // A trial, off by default: the browser takes a drawer to its snap points as well.
  const stopsNatively = hasStops && content.ownerDocument.documentElement.dataset.vaulSnaps === 'native';
  const tracker = createVelocityTracker();
  const Timeline = (view as unknown as { ScrollTimeline: new (options: object) => AnimationTimeline }).ScrollTimeline;
  const stopsOf = () => snapMarkers(host).map((marker) => parseFloat(marker.style.top));

  /** Let go of now, it'd go out of sight. */
  let out = false;
  /** When that was last so. */
  let wasOut = -Infinity;
  /**
   * What the browser does with it when it's let go of: snap to `scroll` and to nothing else, or to
   * whichever stop it picks itself. Safari leaves for another stop as soon as the one it's at is gone,
   * unless it's being scrolled.
   */
  const snapTo = (scroll: number | null, or?: number) => {
    if (scroll !== null) host.style.setProperty('--vaul-aim', `${Math.max(0, scroll)}px`);
    if (or !== undefined) host.style.setProperty('--vaul-aim-or', `${or}px`);
    const aim = scroll === null ? undefined : or === undefined ? 'one' : 'either';
    if (aim === host.dataset.vaulAim) return;
    const changed = !aim !== !host.dataset.vaulAim;
    if (aim) host.dataset.vaulAim = aim;
    else delete host.dataset.vaulAim;
    if (changed) for (const marker of closedAndStops(host)) marker.style.scrollSnapAlign = aim ? '' : 'start';
  };
  /** Let go of now, the browser picks whether it closes or goes back. */
  let free = false;
  /** Where the browser has the scroll for each stop, with the drawer `lead` px ahead of it. */
  let shifted: number | null = null;
  const shiftStops = (lead: number | null) => {
    if (shifted === lead) return;
    shifted = lead;
    closedAndStops(host).forEach((marker, index) => {
      const shift = index ? -lead! : TOOLBAR_BLEED - BEYOND - Math.max(0, lead!) - parseFloat(marker.style.top);
      marker.style.marginTop = lead === null ? '' : `${shift}px`;
    });
  };
  /** The stop the browser takes it to. */
  let braking: number | null = null;
  let trusted = true;
  /**
   * Decided during the drag, as the browser picks where to go in the same instant the finger lifts,
   * and a page only gets to do anything about it a few frames later. Until then the drawer coasts on
   * at the finger's speed, which is how the way to a snap point begins too (see `slide`). Too fast for
   * that, it has to slow down right away, which only the browser can.
   *
   * Without snap points it's all up to the browser: it knows the finger's speed best, and
   * turns around at once where coasting on would be the wrong way first. Not from past open though,
   * where the way back would speed up as the stretch gives.
   */
  const aim = (position: number, time: number) => {
    const velocity = -tracker.velocity(time);
    const open = openAt();
    const target = chooseStop([TOOLBAR_BLEED, ...stopsOf()], position, velocity, projections.get(host));
    if (out) wasOut = time;
    out = target === TOOLBAR_BLEED;
    // It only does for real touches, not for ones made up by a script, like in tests.
    if (held?.scripted || !trusted) return snapNatively(out && !held);
    const scrolling = Math.abs(host.scrollTop - start) >= 1;
    const lead = leads.get(host) ?? 0;
    const closed = TOOLBAR_BLEED - BEYOND - Math.max(0, lead);
    if (!hasStops || stopsNatively) {
      out = false;
      // A quick flick may be over before its scroll is seen to change here.
      free = position < open;
      snapNatively(free);
      if (stopsNatively) return shiftStops(free && scrolling ? lead : null);
      return free && scrolling ? snapTo(closed, open - lead) : snapTo(null);
    }
    const brakes =
      scrolling && !out && position < open && shootsPast(Math.sign(velocity) * (target - position), Math.abs(velocity));
    braking = brakes ? target : null;
    snapNatively(out || brakes);
    snapTo(!scrolling ? null : out ? closed : brakes ? target - lead : null);
  };
  /** Back to how it was, for when it's at rest. */
  const unaim = () => {
    out = free = false;
    braking = null;
    snapTo(null);
    shiftStops(null);
    snapNatively(true);
  };

  const openAt = () => {
    const stops = stopsOf();
    return stops[stops.length - 1] ?? 0;
  };

  /** The touch that may move the drawer, until it's known whose it is. */
  let pressed: { x: number; y: number; along: number; scroll: number } | null = null;
  /**
   * The finger moves the drawer. `position` is where it has it, in px of scroll, from `start` with the
   * finger at `along`. `lead` is how far that is ahead of the scroll, once the browser has it.
   */
  let held: {
    start: number;
    along: number;
    position: number;
    lead: number | null;
    /** The lead as last measured, and whether that's final. */
    measured: number | null;
    known: boolean;
    waited: number;
    /** It's scrolled from here instead. */
    scripted: boolean;
  } | null = null;
  // Safari paints the whole drawer again each time its viewport gains or loses a transform or a layer.
  const restoreLayer = snapshotStyles(host, ['will-change', 'transform']);
  host.style.willChange = 'transform';

  /** Native scrolling in the drawer may take it along. See `aimNative`. */
  let armed = false;
  let start = 0;
  /** Whether nothing in the drawer could take a swipe up, or down, instead of it. */
  let alone = { up: false, down: false };
  let pause = 0;
  let frozen: (() => void) | null = null;

  /** The way there. Its scroll is at the stop already; `left` is how far the drawer still is from it. */
  let settling: { slide: Animation; effects: Animation[]; left: (time: number) => number } | null = null;
  let leaving = false;

  const stop = () => {
    if (!settling) return 0;
    const { slide, effects, left } = settling;
    // Its own `currentTime` is that of the last frame the page drew, which may be a while ago.
    const offset = left(view.performance.now() - Number(slide.startTime ?? 0));
    settling = null;
    leaving = false;
    handOver.delete(sheet);
    slide.onfinish = null;
    slide.cancel();
    effects.forEach((effect) => effect.cancel());
    delete host.dataset.vaulSettling;
    return offset;
  };

  const snapType = host.style.scrollSnapType;
  const snapNatively = (native: boolean) => {
    const type = native ? snapType : 'none';
    if (host.style.scrollSnapType !== type) host.style.scrollSnapType = type;
  };

  /* The finger ------------------------------------------------------------------------------ */

  // In the viewport's own coordinates the drawer always opens upward, whichever its edge.
  const at = (travel: number) => `translateY(${-travel}px)`;
  host.style.transform = at(0);
  const shownAt = (position: number, open: number) => (position > open ? open + dampen(position - open) : position);

  /**
   * Holds the drawer `lead` px ahead of the scroll, and back past its open position. With a `stop`,
   * it's also shown there wherever the scroll is between that stop and `lead` px short of it.
   */
  let lifted: Animation | null = null;
  let dropping = 0;
  const lift = (lead: number, stop?: number) => {
    view.clearTimeout(dropping);
    leads.set(host, lead);
    const open = openAt();
    const range = host.scrollHeight - host.clientHeight;
    if (!(range > 0)) return;
    const ends = stop === undefined ? [] : [stop, stop - lead].sort((a, b) => a - b);
    const points = [0, ...ends, ...STRETCH.map((pull) => open - lead + pull), range]
      .filter((scroll) => scroll >= 0 && scroll <= range)
      .sort((a, b) => a - b)
      .filter((scroll, index, all) => !index || scroll !== all[index - 1]);
    const keyframes = points.map((scroll) => ({
      offset: scroll / range,
      translate: `0px ${
        Math.round((scroll - (scroll >= ends[0]! && scroll <= ends[1]! ? stop! : shownAt(scroll + lead, open))) * 1e3) /
        1e3
      }px`,
    }));
    if (lifted) return (lifted.effect as KeyframeEffect).setKeyframes(keyframes);
    lifted = sheet.animate(keyframes, {
      fill: 'both',
      easing: 'linear',
      timeline: new Timeline({ source: host, axis: 'block' }),
    });
  };
  /** What's left to make up for, as the lead turned out different. */
  let catching: { animation: Animation; distance: number } | null = null;
  const drop = () => {
    view.clearTimeout(dropping);
    leads.delete(host);
    lifted?.cancel();
    lifted = null;
    catching?.animation.cancel();
    catching = null;
    host.style.transform = at(0);
    if (!settling) delete host.dataset.vaulSettling;
  };

  /**
   * `late` is for when the page was busy, while the browser went on scrolling. The page is only told
   * where the finger is by then, before it's told of the scroll.
   */
  const moveTo = (position: number, time: number, late: boolean) => {
    const grip = held!;
    grip.position = Math.max(0, position);
    aim(grip.position, time);
    // Held still, it's no longer headed where its speed was taking it.
    view.clearTimeout(pause);
    pause = view.setTimeout(() => held === grip && aim(grip.position, view.performance.now()), 70);
    const scroll = host.scrollTop;
    if (grip.lead === null) {
      // Until the browser takes over, which it does from where the finger is by then.
      const open = openAt();
      if (Math.abs(position - grip.start) < TOUCH_SLOP && Math.abs(scroll - grip.start) < 1) {
        host.style.transform = at(shownAt(grip.position, open) - shownAt(grip.start, open));
        return;
      }
      // Then it's shown where the scroll has it, until `measure` knows how far off that is.
      grip.lead = late ? 0 : Math.max(-MAX_LEAD, Math.min(MAX_LEAD, grip.position - scroll));
      lift(grip.lead);
      host.style.transform = at(0);
      return;
    }
    // Something keeps it from scrolling.
    if (grip.measured === null && !grip.scripted && !late && Math.abs(scroll - grip.start) < 1)
      grip.scripted = ++grip.waited > PATIENCE;
    if (grip.scripted) host.scrollTop = grip.position - grip.lead;
    // The scroll is only up to date with the finger right before it's painted.
    else if (!grip.known) measuring ||= view.requestAnimationFrame(measure);
  };
  let measuring = 0;
  /**
   * The browser may take one more move to start, and is that much further behind then. Once two
   * frames agree on how far, the drawer makes up for it a little at a time.
   */
  const measure = () => {
    measuring = 0;
    const grip = held;
    const scroll = host.scrollTop;
    if (!grip || grip.lead === null || grip.scripted || Math.abs(scroll - grip.start) < 1) return;
    const lead = grip.position - scroll;
    grip.known = grip.measured !== null && Math.abs(lead - grip.measured) < 1.5;
    grip.measured = lead;
    if (!grip.known || Math.abs(lead - grip.lead) < 1) return;
    const open = openAt();
    const distance = shownAt(scroll + lead, open) - shownAt(scroll + grip.lead, open);
    grip.lead = lead;
    lift(lead);
    const animation = host.animate([{ transform: at(-distance) }, { transform: at(0) }], {
      duration: CATCH_UP,
      easing: 'ease-out',
    });
    catching = { animation, distance };
    // What the browser would take it to is that far off as well.
    aim(grip.position, view.performance.now());
  };

  const take = (event: TouchEvent) => {
    const touch = event.touches[0]!;
    const { x, y, along } = pressed!;
    const across = axis.horizontal ? Math.abs(touch.clientY - y) : Math.abs(touch.clientX - x);
    const moved = axis.along(touch) - along;
    const distance = Math.max(across, Math.abs(moved));
    if (!distance) return;
    if (
      across > Math.abs(moved) ||
      event.defaultPrevented ||
      isTaken(event.target, content) ||
      staysPut(event.target, content, axis.horizontal, moved > 0)
    ) {
      // Which way it goes isn't clear from the first pixels.
      if (distance >= 3) pressed = null;
      return;
    }
    if (distance < 3) return;
    armed = false;
    view.clearTimeout(pause);
    snapNatively(false);
    start = pressed!.scroll;
    held = {
      start,
      along,
      position: start,
      lead: null,
      measured: null,
      known: false,
      waited: 0,
      scripted: !event.isTrusted,
    };
  };

  const letGo = (event: TouchEvent) => {
    const grip = held!;
    held = pressed = null;
    view.clearTimeout(pause);
    const open = openAt();
    const scroll = host.scrollTop;
    const native = grip.lead !== null && !grip.scripted;
    // Where it's seen. How far behind the finger that is may not be known yet.
    let { position } = grip;
    if (native) position = grip.measured === null ? scroll + grip.lead! : position + grip.lead! - grip.measured;
    let shown = shownAt(position, open);
    if (catching) shown -= catching.distance * (1 - (catching.animation.effect!.getComputedTiming().progress ?? 1));
    if (!content.isConnected || content.dataset.state === 'closed' || activeTravel(sheet)) {
      drop();
      return unaim();
    }
    const speed = event.type === 'touchcancel' ? 0 : -tracker.velocity(event.timeStamp);
    const velocity = speed * give(position - open);
    // From where the finger has it, as it's seen a little behind that.
    const target = out ? 0 : chooseStop(stopsOf(), shownAt(grip.position, open), velocity, projections.get(host));
    const go = () => {
      const aimed = out || braking !== null;
      unaim();
      if (native && !aimed) freeze();
      // What it does until it's taken over from here.
      const coasting = native
        ? (time: number) => shown + shownAt(position + speed * time, open) - shownAt(position, open)
        : null;
      settle(target, shown, velocity, native ? coastsFrom(event) : event.timeStamp, scroll, coasting);
    };
    if (native && free) (stopsNatively ? followToStop : follow)(go);
    else if (native && (out || braking === target)) arrive(target, go);
    else go();
  };
  let last = 0;
  /** It coasts on from the finger's last move, rather than from when it's lifted a moment later. */
  let moved = 0;
  const coastsFrom = (event: TouchEvent) => Math.max(moved, event.timeStamp - 2 * (1000 / 60));

  /** UI SDK takes this for the end of the scroll, and reports the snap point as v1 did: right as the
   * finger lifts. Closing, it unmounts the drawer once its animations are over. */
  const report = () => {
    host.dispatchEvent(new Event('scroll'));
    host.dispatchEvent(new Event('scrollend'));
  };

  /** The browser has it from here. */
  let arriving = 0;
  const shownNow = () => shownAt(host.scrollTop + (leads.get(host) ?? 0), openAt());
  /** It got there, or it's caught on the way. Returns where it's shown. */
  const arrived = () => {
    view.cancelAnimationFrame(arriving);
    arriving = 0;
    rest = null;
    const shown = shownNow();
    drop();
    unaim();
    return shown;
  };
  /** What's left to do once the browser has stopped. */
  let rest: (() => void) | null = null;
  /** It has stopped, `shown` a fraction of a px from the stop it's for. */
  const land = (shown: number, target: number) => {
    // Safari may take its time to scroll it there, right after it has stopped by itself.
    lift(shown - host.scrollTop, target);
    leads.delete(host);
    view.cancelAnimationFrame(arriving);
    arriving = 0;
    rest = null;
    unaim();
    host.scrollTop = target;
    dropping = view.setTimeout(drop, 500);
    report();
  };
  /** Waits for the browser to take it to `target`. `otherwise` is for when it turns out it won't. */
  const arrive = (target: number, otherwise: () => void) => {
    const began = host.scrollTop;
    const way = Math.sign(target - shownNow());
    const late = !out && view.performance.now() - wasOut < 100;
    let last = began;
    let still = 0;
    const take = () => {
      const shown = arrived();
      freeze();
      settle(target, shown, 0, view.performance.now(), host.scrollTop, null);
    };
    rest = () => {
      const shown = shownNow();
      if (Math.abs(shown - target) > 2) return take();
      land(shown, target);
    };
    // Clipping its viewport again would have Safari stop showing `lift`, as that also follows the scroll.
    if (!out) host.dataset.vaulSettling = '';
    const check = () => {
      const scroll = host.scrollTop;
      still = Math.abs(scroll - last) < 0.5 ? still + 1 : 0;
      last = scroll;
      if (!content.isConnected || content.dataset.state === 'closed') return void arrived();
      // It never took this for a scroll.
      if (still === 6 && Math.abs(scroll - began) < 1) {
        arriving = 0;
        rest = null;
        return otherwise();
      }
      // It hadn't heard yet that it isn't to go out of sight anymore. Brought back from there, the
      // drawer would seem to open by itself.
      if (late && !out && scroll < began - 12) {
        braking = null;
        out = true;
        delete host.dataset.vaulSettling;
        snapTo(TOOLBAR_BLEED - BEYOND - Math.max(0, leads.get(host) ?? 0));
      }
      // It hadn't heard yet of where to go, and is headed elsewhere.
      if (!out && way * (shownNow() - target) > 12) return take();
      if (still < 60) arriving = view.requestAnimationFrame(check);
      // `closeOutOfSight` has closed it by then, otherwise.
      else if (!out) rest?.();
    };
    arriving = view.requestAnimationFrame(check);
  };

  /** Waits to see which way the browser takes it. `otherwise` is for when it doesn't. */
  const follow = (otherwise: () => void) => {
    const began = host.scrollTop;
    let frames = 0;
    const check = () => {
      const moved = host.scrollTop - began;
      arriving = 0;
      if (!content.isConnected || content.dataset.state === 'closed') return void arrived();
      if (Math.abs(moved) < 3) {
        if (++frames > 6) return otherwise();
        arriving = view.requestAnimationFrame(check);
        return;
      }
      free = false;
      out = moved < 0;
      braking = out ? null : openAt();
      arrive(out ? 0 : openAt(), otherwise);
    };
    arriving = view.requestAnimationFrame(check);
  };

  /** Waits for the browser to take it to any of the stops, or out of sight. */
  const followToStop = (otherwise: () => void) => {
    const began = host.scrollTop;
    const lowest = stopsOf()[0] ?? 0;
    let last = began;
    let still = 0;
    host.dataset.vaulSettling = '';
    rest = () => {
      const shown = shownNow();
      const target = stopsOf().reduce((best, stop) => (Math.abs(stop - shown) < Math.abs(best - shown) ? stop : best));
      if (Math.abs(shown - target) <= 2) return land(shown, target);
      arrived();
      freeze();
      settle(target, shown, 0, view.performance.now(), host.scrollTop, null);
    };
    const check = () => {
      const scroll = host.scrollTop;
      still = Math.abs(scroll - last) < 0.5 ? still + 1 : 0;
      if (!content.isConnected || content.dataset.state === 'closed') return void arrived();
      if (still === 6 && Math.abs(scroll - began) < 1) {
        arriving = 0;
        rest = null;
        return otherwise();
      }
      // `closeOutOfSight` closes it from here.
      if (!out && scroll < last && shownNow() < lowest - 12) {
        out = true;
        free = false;
        delete host.dataset.vaulSettling;
      }
      last = scroll;
      if (still < 60) arriving = view.requestAnimationFrame(check);
      else if (!out) rest?.();
    };
    arriving = view.requestAnimationFrame(check);
  };

  /* Native scrolling ------------------------------------------------------------------------ */

  const aimNative = (time: number, finger: number) => {
    // The scroll position is behind the finger. In a quick flick it's only seen to change once the
    // finger has lifted.
    const swiped = finger - pressedAt;
    const taken = Math.abs(swiped) >= TOUCH_SLOP && (swiped > 0 ? alone.down : alone.up);
    if (taken || !(Math.abs(host.scrollTop - start) < 1)) return aim(host.scrollTop, time);
    unaim();
  };
  let pressedAt = 0;

  /** Stops the drawer from coasting on, for as long as it takes the browser to notice. */
  const freeze = () => {
    const { overflowY } = host.style;
    host.style.overflowY = 'hidden';
    let frame = view.requestAnimationFrame(() => {
      frame = view.requestAnimationFrame(() => frozen?.());
    });
    frozen = () => {
      frozen = null;
      view.cancelAnimationFrame(frame);
      host.style.overflowY = overflowY;
    };
  };

  /* The release ----------------------------------------------------------------------------- */

  /**
   * From where it's shown to a stop, or to 0, out of sight. It starts as the finger lifts, however
   * long it takes to be painted: until then the browser has it `coasting` on.
   */
  function settle(
    target: number,
    from: number,
    velocity: number,
    time: number,
    scrolled: number,
    coasting: ((time: number) => number) | null,
  ) {
    drop();
    host.scrollTop = target;
    snapNatively(true);
    leaving = !target;
    if (!leaving) {
      report();
      if (!content.isConnected || content.dataset.state === 'closed') return;
    }
    // Elsewhere if the drawer's owner refused that stop.
    const to = host.scrollTop;
    if (Math.abs(to - from) >= 0.5) slide(from, to, velocity, time, from - scrolled, coasting);
    if (leaving) report();
  }

  function slide(
    from: number,
    to: number,
    velocity: number,
    time: number,
    ahead: number,
    coasting: ((time: number) => number) | null,
  ) {
    // A side drawer slows down at the edge of the screen, where it's last seen. Below and above it,
    // Safari may show what's behind its toolbars.
    const end = leaving && (axis.horizontal || !paintsBehindToolbar(content)) ? Math.min(from, TOOLBAR_BLEED) : to;
    const delay = coasting ? UNTIL_PAINTED : 0;
    const spring = coasting
      ? springTo(coasting(delay), end, coasting(delay + 0.5) * 2 - coasting(delay) * 2, leaving)
      : springTo(from, end, velocity, leaving);
    const shown = (now: number) => (coasting && now < delay ? coasting(Math.max(0, now)) : spring.at(now - delay));
    const count = Math.ceil((delay + spring.duration) / SAMPLE);
    const way = Array.from({ length: count + 1 }, (_, index) => shown(index * SAMPLE));
    // With the easing spelled out, what's behind it moves on the compositor too (see `onCompositor`).
    const timing = { duration: count * SAMPLE, fill: 'backwards' as const, easing: 'linear' };
    const range = openAt() + OVERSCROLL_ROOM;
    const root = content.getRootNode() as Document | ShadowRoot;
    const following = new Set([...content.ownerDocument.getAnimations(), ...(root.getAnimations?.() ?? [])]);
    const effects: Animation[] = [];
    // What the scroll drives, like the overlay, is at the stop already too. It goes there along
    // with the drawer instead, from where the scroll had it.
    following.forEach((animation) => {
      if ((animation.timeline as { source?: Element } | null)?.source !== host) return;
      const element = (animation.effect as KeyframeEffect | null)?.target;
      const sample = element && element !== host && sampler(animation);
      if (!element || !sample || isIdleVariable(element as HTMLElement, sample.property)) return;
      const values = way.map((position) => {
        const behind = from === end ? 0 : (ahead * (position - end)) / (from - end);
        return sample.at(Math.max(0, Math.min(1, (position - behind) / range)));
      });
      if (values.every((value) => value === values[0])) return;
      effects.push(element.animate({ [sample.property]: values.map(String) }, timing));
    });
    const motion = sheet.animate(
      { translate: way.map((position) => `0px ${Math.round((to - position) * 1e3) / 1e3}px`) },
      timing,
    );
    for (const animation of [motion, ...effects]) animation.startTime = time;
    // UI SDK only waits for what starts on the frame it closes on.
    if (leaving) holdUntilDone(sheet, motion, timing.duration);
    // The part of the screen that takes touches is at the stop already, and would cut into the drawer
    // on its way down.
    host.dataset.vaulSettling = '';
    settling = { slide: motion, effects, left: (now) => to - shown(now) };
    handOver.set(sheet, stop);
    motion.onfinish = () => {
      stop();
      layOutRange(host);
    };
  }

  /* Listening ------------------------------------------------------------------------------- */

  on(host, 'touchstart', (event) => {
    view.clearTimeout(pause);
    frozen?.();
    tracker.reset();
    if (event.touches?.length !== 1) {
      // A second finger lets go of it. `touchend` comes once both are up.
      armed = false;
      return;
    }
    const touch = event.touches[0]!;
    armed = hasStops;
    // Caught on its way: held where it is.
    if (settling || arriving || out || braking !== null) {
      const shown = settling ? host.scrollTop - stop() : arrived();
      const open = openAt();
      snapNatively(false);
      lift(0);
      host.scrollTop = shown > open ? open + undampen(shown - open) : shown;
      start = NaN;
    } else {
      start = host.scrollTop;
      if (!activeTravel(sheet)) lift(0);
    }
    last = axis.along(touch);
    moved = event.timeStamp;
    pressed = { x: touch.clientX, y: touch.clientY, along: last, scroll: host.scrollTop };
    pressedAt = touch.clientY;
    alone = {
      up: !staysPut(event.target, content, false),
      down: !staysPut(event.target, content, false, true),
    };
    tracker.add(event.timeStamp, last);
  });

  on(host, 'touchmove', (event) => {
    if (event.touches?.length !== 1) {
      armed = false;
      if (!held) unaim();
      return;
    }
    const before = last;
    last = axis.along(event.touches[0]!);
    trusted = event.isTrusted;
    const late = trusted && event.timeStamp - moved > SILENCE && Math.abs(last - before) > 2 * TOUCH_SLOP;
    moved = event.timeStamp;
    tracker.add(moved, last);
    if (!held && pressed) take(event);
    if (held) return moveTo(held.start + held.along - last, event.timeStamp, late);
    if (!armed) return;
    const finger = event.touches[0]!.clientY;
    aimNative(event.timeStamp, finger);
    // Held still, it's no longer headed where its speed was taking it.
    view.clearTimeout(pause);
    pause = view.setTimeout(() => armed && aimNative(view.performance.now(), finger), 70);
  });

  // On the window, so UI SDK has heard of the finger lifting first.
  const end = (event: TouchEvent) => {
    if (event.touches?.length || !event.composedPath().includes(host)) return;
    view.clearTimeout(pause);
    if (held) return letGo(event);
    pressed = null;
    const wasArmed = armed;
    armed = false;
    const released = host.scrollTop;
    const open = openAt();
    const closed = content.dataset.state === 'closed' || !!activeTravel(sheet);
    const speed = event.type === 'touchcancel' ? 0 : -tracker.velocity(event.timeStamp);
    const shown = shownAt(released, open);
    const go = (target: number) => {
      const aimed = out || braking !== null;
      unaim();
      if (!aimed) freeze();
      const velocity = speed * give(released - open);
      settle(target, shown, velocity, coastsFrom(event), released, (time) => shownAt(released + speed * time, open));
    };
    // Stretched by what scrolls inside it, or caught while it was.
    if (released > open + 1 && !closed) return go(open);
    // On its way out with the momentum it has.
    if (out && !closed) return drop();
    const aimed = host.style.scrollSnapType === 'none' || braking !== null;
    if (!wasArmed || !aimed || closed || event.type === 'touchcancel') {
      drop();
      return unaim();
    }
    const target = chooseStop(stopsOf(), released, speed, projections.get(host));
    if (braking === target) return arrive(target, () => go(target));
    // At the highest stop already, where what's left of the swipe is for the content.
    if (Math.abs(target - released) < 1) {
      drop();
      return unaim();
    }
    go(target);
  };
  on(view, 'touchend', end);
  on(view, 'touchcancel', end);

  // Each move is a scroll of its own to Safari, and so is the jump to the stop, which UI SDK already
  // knows of. It would have the overlay follow the scroll again, ahead of the drawer.
  on(
    host,
    'scrollend',
    (event) => {
      if (out && !held && !armed) arrived();
      else if (event.isTrusted && (settling || held || arriving || braking !== null)) {
        event.stopImmediatePropagation();
        if (!held && !armed) rest?.();
      }
    },
    { capture: true },
  );

  return () => {
    view.clearTimeout(pause);
    view.cancelAnimationFrame(measuring);
    view.cancelAnimationFrame(arriving);
    frozen?.();
    held = pressed = null;
    drop();
    unaim();
    restoreLayer();
    snapNatively(true);
    // Swiped away, it's on its way out.
    if (settling && !leaving) host.scrollTop -= stop();
  };
}
