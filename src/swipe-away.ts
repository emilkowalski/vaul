import { createVelocityTracker } from '@ui-sdk/core/gesture';
import { containsDeep, eventGroup, isIOS, originalTarget, snapMarkers, snapshotStyles, viewportOf } from './dom';
import { asContentEvent, type DragCallbacks } from './drag-core';
import { EASE, OVERSCROLL_ROOM, SETTLE_DURATION, STRETCH_ROOM, TOOLBAR_BLEED } from './constants';
import {
  dampen,
  followFinger,
  followsFinger,
  leads,
  projections,
  scrollAxis,
  staysPut,
  TOUCH_SLOP,
  undampen,
} from './follow-finger';
import { activeTravel, catchUp, refitRanges } from './spring-keyframes';

/**
 * What only UI SDK's scroll-snap driver needs, the one that moves a drawer by native scrolling on
 * touch screens. It's loaded on its own (see `lazy.ts`), so a page used with a mouse doesn't load
 * it unless one of its drawers asks for `driver="scroll-snap"`.
 */

/**
 * UI SDK adds this to the page the first time a drawer opens on iOS, and Safari then works out the
 * styles of the whole page again, as the drawer starts to rise. Here already, UI SDK leaves it be. It
 * has to be the same to the letter for that.
 */
function addGuardStyle(doc: Document) {
  const id = 'ui-sdk-scroll-guard';
  // With a nonce, or in a frame, which may get one from its parent, UI SDK does it its own way.
  if (!doc.head || doc.getElementById(id) || doc.querySelector('meta[property="csp-nonce"]')) return;
  if (doc.defaultView !== doc.defaultView?.parent) return;
  const style = doc.createElement('style');
  style.id = id;
  style.textContent = '@layer ui-sdk { [data-scroll-guard], [data-scroll-guard] * { overscroll-behavior: contain } }';
  const others = doc.head.querySelectorAll(':scope > style[id^="ui-sdk-"]');
  if (others.length) others[others.length - 1]!.after(style);
  else doc.head.prepend(style);
}
// This is loaded while the browser is idle.
if (typeof document !== 'undefined' && isIOS()) addGuardStyle(document);

type TouchListener = (event: TouchEvent) => void;

function listenToTouch(
  el: HTMLElement,
  on: ReturnType<typeof eventGroup>['on'],
  start: TouchListener,
  move: TouchListener,
  end: TouchListener,
  cancel = end,
) {
  on(el, 'touchstart', start);
  on(el, 'touchmove', move);
  on(el, 'touchend', end);
  on(el, 'touchcancel', cancel);
}

/** Where its scroll has the drawer fully open. Its range can go on past that. */
function openAt(host: HTMLElement) {
  const range = host.scrollHeight - host.clientHeight;
  return Math.min(range, parseFloat(snapMarkers(host).pop()?.style.top ?? '') || range);
}

/** The scroll timeline's computed CSS value can be one frame behind scrollTop. */
function nativeDragProgress(host: HTMLElement, content: HTMLElement) {
  // With snap points the largest stop need not be the content height.
  if (content.dataset.vaulSnapPoints === 'true') {
    return (
      1 - Number(content.ownerDocument.defaultView!.getComputedStyle(content).getPropertyValue('--drawer-progress'))
    );
  }
  const full = openAt(host);
  const height = scrollAxis(content).size();
  return height ? Math.max(0, Math.min(1, (full - host.scrollTop) / height)) : 0;
}

/**
 * Make the decision during the drag, before the browser chooses a momentum target.
 * When a flick from the top projects closest to closed, leave only the two ends.
 * The browser keeps moving the sheet and its overlay on the same scroll timeline.
 */
export function skipStopsOnFlick(content: HTMLElement, projection: number) {
  const host = viewportOf(content);
  const view = host?.ownerDocument.defaultView;
  if (!host || !view) return;

  const tracker = createVelocityTracker();
  let markers: HTMLElement[] = [];
  let skipping = false;
  let closeBelow = 0;
  let timer = 0;
  const restore = () => {
    if (!skipping) return;
    view.clearTimeout(timer);
    skipping = false;
    // `followFinger` has them off for the same reason, and puts them back.
    if ('vaulAim' in host.dataset) return;
    for (const marker of markers) marker.style.scrollSnapAlign = 'start';
  };
  const start = (event: TouchEvent) => {
    restore();
    markers = [];
    if (event.touches?.length !== 1 || host.scrollTop < openAt(host) - 1) return;
    markers = snapMarkers(host).slice(0, -1);
    if (!markers.length) return;
    // Halfway between the first stop and the screen edge, as in the pointer driver.
    closeBelow = (parseFloat(markers[0]!.style.top) + TOOLBAR_BLEED) / 2;
    tracker.reset();
    tracker.add(event.timeStamp, event.touches[0].clientY);
  };
  const move = (event: TouchEvent) => {
    if (!markers.length || event.touches.length !== 1 || 'vaulAim' in host.dataset) return;
    tracker.add(event.timeStamp, event.touches[0].clientY);
    const speed = tracker.velocity(event.timeStamp);
    if (speed <= 0 || host.scrollTop - speed * projection > closeBelow) return restore();
    if (!skipping) {
      skipping = true;
      for (const marker of markers) marker.style.scrollSnapAlign = '';
    }
    // Chromium can hold the last move until lift. After a pause that sample alone
    // must not disable the stops again just as the browser chooses one.
    view.clearTimeout(timer);
    timer = view.setTimeout(() => {
      tracker.reset();
      restore();
    }, 70);
  };
  const end = (event: TouchEvent) => {
    // With snapping off, `followFinger` picks where it goes, and any of the stops may be the one.
    if (!skipping || host.style.scrollSnapType === 'none' || tracker.velocity(event.timeStamp) <= 0) return restore();
    view.clearTimeout(timer);
    // Fallback for WebKit versions without scrollend if the swipe didn't dismiss.
    timer = view.setTimeout(restore, 1000);
  };

  const { on, abort } = eventGroup(view);
  listenToTouch(host, on, start, move, end, restore);
  on(host, 'scrollend', restore);
  projections.set(host, projection);
  return () => {
    abort();
    projections.delete(host);
    restore();
  };
}

type Viewport = {
  host: HTMLElement;
  content: HTMLElement;
  view: Window & typeof globalThis;
  on: ReturnType<typeof eventGroup>['on'];
};

/** These listeners share one lifetime, even when the SDK switches drivers while open. */
export function attachNativeScroll(content: HTMLElement, dismissible: boolean) {
  const host = viewportOf(content);
  const view = host?.ownerDocument.defaultView;
  if (!host || !view) return;
  const { on, abort } = eventGroup(view);
  const viewport = { content, host, view, on };
  guardOutsideDrag(viewport);
  const restoreGuard = passGuard(viewport);
  // A non-dismissible drawer keeps the browser's elastic overscroll.
  const follows = dismissible && followsFinger(viewport);
  const untrim = endAtOpen(viewport, follows ? STRETCH_ROOM : 0);
  catchInPlace(viewport, follows);
  const unfollow = follows && followFinger(viewport);
  const unstretch = dismissible && !unfollow && stretchPastOpen(viewport);
  bounceAtEnd(viewport);
  const letGo = unclipWhileHeld(viewport);
  const stop = dismissible && closeOutOfSight(viewport);
  return () => {
    if (unfollow) unfollow();
    letGo();
    abort();
    restoreGuard();
    untrim?.();
    if (unstretch) unstretch();
    if (stop) stop();
  };
}

/**
 * To keep the page behind a modal drawer from scrolling on iOS, UI SDK listens on the document for
 * moves it can cancel. Safari then asks the page about each touch before it scrolls anything, and
 * with the page busy, the drawer stands still and jumps to the finger later. UI SDK never cancels one
 * inside the drawer's viewport, as that scrolls itself, so the listener is a passive one for those.
 */
function passGuard({ content, host, on }: Viewport) {
  const doc = host.ownerDocument;
  const own = (object: object, key: string) => Object.prototype.hasOwnProperty.call(object, key);
  if (!isIOS() || own(content, 'setAttribute')) return () => {};
  const mark = 'data-scroll-guard';
  let guard: { listener: EventListener; options: AddEventListenerOptions } | null = null;
  // UI SDK marks the drawer right before it adds the listener, in the same task. It does so again
  // whenever a drawer with snap points takes over the page.
  content.setAttribute = function (this: HTMLElement, name: string, value: string) {
    Element.prototype.setAttribute.call(this, name, value);
    if (name !== mark || own(doc, 'addEventListener')) return;
    const add = doc.addEventListener;
    const intercept = function (
      this: Document,
      type: string,
      listener: EventListener,
      options?: AddEventListenerOptions | boolean,
    ) {
      if (type !== 'touchmove' || typeof options !== 'object' || options.passive !== false)
        return add.call(this, type, listener, options);
      unpatch();
      guard = { listener, options };
      add.call(this, type, listener, { ...options, passive: true });
    } as Document['addEventListener'];
    const unpatch = () => {
      if (doc.addEventListener === intercept) delete (doc as Partial<Document>).addEventListener;
    };
    doc.addEventListener = intercept;
    queueMicrotask(unpatch);
  };
  // For a touch that starts outside the drawer, like in a popup above it, it can cancel again.
  on(doc, 'touchstart', (event) => {
    if (!guard || !content.hasAttribute(mark)) return;
    doc.removeEventListener('touchmove', guard.listener);
    doc.addEventListener('touchmove', guard.listener, {
      ...guard.options,
      passive: event.composedPath().includes(host),
    });
  });
  return () => void delete (content as Partial<HTMLElement>).setAttribute;
}

/**
 * Closes a natively scrolled drawer once it's swiped out of sight. On iOS, UI SDK waits for the
 * scroll to come to rest out there, which takes a while, and until then the drawer is still open:
 * the next swipe up pulls it back from below the screen.
 */
function closeOutOfSight({ content, host, view, on }: Viewport) {
  // The closed marker sits 120px offscreen. Moving it to the edge makes
  // WebKit decelerate for another 600ms. Leave it there and drop the return
  // stop instead once a single-stop sheet has passed its visible halfway point.
  const axis = scrollAxis(content);
  let stop: HTMLElement | null = null;
  let halfway = 0;
  let last = 0;
  const reset = () => {
    if (stop) stop.style.scrollSnapAlign = 'start';
    stop = null;
  };
  let touching = false;
  let swiped = false;
  let settling = 0;
  let returning = 0;
  let restore: (() => void) | undefined;

  const check = () => {
    if (returning && host.scrollTop < returning) host.scrollTop = returning;
    if (!swiped || touching || restore || host.scrollTop + Math.max(0, leads.get(host) ?? 0) > TOOLBAR_BLEED) return;
    // On its way out already. See `followFinger`.
    if ('vaulSettling' in host.dataset) return;
    // At its lowest snap point rather than out of sight, if it can't be dismissed.
    const edge = content.dataset.vaulDrawerDirection;
    let boundary = edge === 'top' || edge === 'left' ? 0 : axis.horizontal ? view.innerWidth : view.innerHeight;
    // Raised onto the keyboard, it leaves behind that rather than at the bottom of the screen.
    if (edge === 'bottom') boundary = Math.min(boundary, host.getBoundingClientRect().bottom - TOOLBAR_BLEED);
    if (axis.position() < boundary - TOOLBAR_BLEED) return;
    // It can't be caught again, nor drift on, and its last stretch is done: UI SDK sees that it's
    // out of view and closes it.
    const { overflowY, pointerEvents } = host.style;
    reset();
    host.style.overflowY = 'hidden';
    host.style.pointerEvents = 'none';
    host.scrollTop = 0;
    restore = () => {
      host.style.overflowY = overflowY;
      host.style.pointerEvents = pointerEvents;
    };
    // The drawer is already offscreen. Let this scroll frame paint before
    // React unmounts it and making the page interactive restyles the tree.
    settling = view.setTimeout(() => {
      host.dispatchEvent(new Event('scrollend'));
      if (!restore) return;
      // A refused close snaps back next frame. Chromium can keep applying
      // the previous fling to that new scroll position, even while hidden.
      // Keep the SDK's chosen stop until the momentum ends or a new touch.
      view.requestAnimationFrame(() => {
        if (!restore) return;
        returning = host.scrollTop;
        swiped = false;
        restore();
        restore = undefined;
        settling = view.setTimeout(() => {
          returning = 0;
        }, 250);
      });
    });
  };
  const onMove = (event: TouchEvent) => {
    touching = true;
    swiped = true;
    if (!stop || !event.touches?.length || 'vaulAim' in host.dataset) return;
    const now = axis.along(event.touches[0]);
    const align = now >= last && host.scrollTop <= halfway ? '' : 'start';
    if (stop.style.scrollSnapAlign !== align) stop.style.scrollSnapAlign = align;
    last = now;
  };
  const onEnd = (event: TouchEvent) => {
    touching = !!event.touches?.length;
    // After UI SDK's own handlers have seen the finger lift.
    if (!swiped || event.type === 'touchcancel') reset();
    view.clearTimeout(settling);
    settling = view.setTimeout(check);
  };
  const onStart = (event: TouchEvent) => {
    returning = 0;
    touching = true;
    swiped = false;
    reset();
    if (event.touches?.length !== 1 || content.dataset.vaulSnapPoints === 'true') return;
    const spacer = host.lastElementChild;
    const open = spacer?.previousElementSibling;
    if (
      !(spacer instanceof HTMLElement) ||
      spacer.style.scrollSnapAlign !== 'none' ||
      !(open instanceof HTMLElement) ||
      open.style.scrollSnapAlign !== 'start'
    )
      return;
    stop = open;
    halfway = (parseFloat(open.style.top) + TOOLBAR_BLEED) / 2;
    last = axis.along(event.touches[0]);
  };

  listenToTouch(host, on, onStart, onMove, onEnd);
  on(host, 'scrollend', reset);
  on(host, 'scroll', check);
  return () => {
    reset();
    view.clearTimeout(settling);
    restore?.();
    restore = undefined;
  };
}

/**
 * Touching a drawer as it opens catches it where UI SDK has it, which isn't quite where it's shown:
 * it's set to rise from the screen's edge rather than from below it (see `mixTranslate`).
 */
function catchInPlace({ content, host, view, on }: Viewport, follows: boolean) {
  const axis = scrollAxis(content);
  const sheet = content.closest<HTMLElement>('[data-vaul-axis]') ?? content;
  let shown: number | null = null;
  const before = (event: TouchEvent) => {
    shown = null;
    const slide = activeTravel(sheet);
    if (!slide || !event.composedPath().includes(host)) return;
    shown = axis.position();
    // A field or a scroll area under the finger needs to stay where it was tapped.
    if (follows && !staysPut(originalTarget(event), content, axis.horizontal)) shown += catchUp(sheet, slide);
  };
  const after = () => {
    if (shown === null) return;
    const shift = axis.position() - shown;
    // What UI SDK has the scroll snap to for as long as it's held.
    const hold = host.lastElementChild;
    if (Math.abs(shift) < 1 || !(hold instanceof HTMLElement) || hold.style.scrollSnapAlign !== 'start') return;
    const top = parseFloat(hold.style.top) + shift;
    hold.style.top = `${top}px`;
    // Safari snaps to something as it's moved, so only then is the scroll set.
    void host.scrollHeight;
    host.scrollTop = top;
  };
  // As the finger lifts, UI SDK removes what holds the drawer and only then reads where it is. The
  // browser has snapped it open by then, so it would jump there. Without snapping it stays put, and
  // UI SDK springs it from where it was held.
  let restore: (() => void) | undefined;
  const release = (event: TouchEvent) => {
    const held = host.lastElementChild;
    if (!event.composedPath().includes(host)) return;
    if (!(held instanceof HTMLElement) || held.style.scrollSnapAlign !== 'start') return;
    restore = snapshotStyles(host, ['scroll-snap-type']);
    host.style.scrollSnapType = 'none';
  };
  const released = () => {
    restore?.();
    restore = undefined;
  };
  on(view, 'touchstart', before, { capture: true });
  // After UI SDK has caught it, before followFinger takes the scroll as the start of the drag.
  on(host, 'touchstart', after);
  for (const type of ['touchend', 'touchcancel'] as const) {
    on(view, type, release, { capture: true });
    on(view, type, released);
  }
}

/**
 * What scrolls inside an open drawer hands a pull at its top on to the drawer. It would at its end
 * too, where the drawer has nowhere to go, and nothing at all would move. It keeps those, and bounces
 * like any page does. See `data-vaul-at-end` in the styles.
 */
function bounceAtEnd({ content, host, on }: Viewport) {
  const mark = (el: HTMLElement) => {
    const end = el.scrollHeight - el.clientHeight;
    // Below its highest stop, the drawer still goes up from there.
    const open = parseFloat(snapMarkers(host).pop()?.style.top ?? '');
    const atEnd = end > 1 && el.scrollTop >= end - 1 && host.scrollTop >= open - 1;
    if (atEnd !== el.hasAttribute('data-vaul-at-end')) el.toggleAttribute('data-vaul-at-end', atEnd);
  };
  on(
    host,
    'scroll',
    (event) => {
      const el = originalTarget(event);
      if (el !== host && el instanceof HTMLElement && containsDeep(content, el)) mark(el);
    },
    { capture: true },
  );
  // The drawer may have moved since, or the content may have grown.
  on(host, 'touchstart', () => host.querySelectorAll<HTMLElement>('[data-vaul-at-end]').forEach(mark), {
    capture: true,
  });
}

const trimmed = new WeakSet<HTMLElement>();

/**
 * UI SDK's native driver lets a drawer scroll 24px past its open position, then snaps it back. That
 * range ends at the open position here instead, so what lies past it is one motion from the finger
 * to rest, with nothing in between to hand over: Vaul's stretch (`stretchPastOpen`), or for
 * non-dismissible drawers the browser's elastic overscroll. One that follows the finger gets `room`
 * to stretch in by scrolling (`followFinger`).
 */
function endAtOpen({ content, host, view }: Viewport, room: number) {
  if (typeof MutationObserver === 'undefined') return;

  const reach = shadowReach(view.getComputedStyle(content).boxShadow);
  /** The page beside a drawer that's narrower than the screen stays usable as well. */
  const clipSides = () => {
    const left = content.offsetLeft;
    const right = host.clientWidth - left - content.offsetWidth;
    host.style.setProperty('--vaul-clip-left', `${Math.max(0, left - reach)}px`);
    host.style.setProperty('--vaul-clip-right', `${Math.max(0, right - reach)}px`);
  };
  const sizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(clipSides);

  // UI SDK marks the end of the scroll range with an element that doesn't snap.
  const trim = () => {
    for (const child of Array.from(host.children)) {
      if (!(child instanceof HTMLElement) || child.style.scrollSnapAlign !== 'none') continue;
      // The last stop is the new end of the range. WebKit uses this to clip the
      // interactive viewport without measuring or writing styles during a drag.
      const last = child.previousElementSibling;
      if (
        (content.dataset.vaulSnapPoints === 'true' || 'interactive' in content.dataset) &&
        last instanceof HTMLElement &&
        view.CSS.supports('-webkit-touch-callout: none')
      ) {
        // The SDK starts a non-dismissible sheet at its first stop, not offscreen.
        // Leave room for the handle's touch target above the top edge, and for the shadow.
        const gap = content.style.getPropertyValue('--vaul-gap') || '0px';
        host.style.setProperty('--vaul-scroll-start', `calc(${content.style.top} - ${gap} - ${reach}px)`);
        host.style.setProperty('--vaul-scroll-range', last.style.top);
        // With a single place to rest, there's no scroll to follow.
        host.dataset.vaulClip = content.dataset.vaulSnapPoints === 'true' ? '' : 'still';
        sizes?.observe(host);
        sizes?.observe(content);
      }
      // Reattaching to the same viewport (e.g. Strict Mode) must not subtract twice.
      if (!trimmed.has(child)) {
        trimmed.add(child);
        child.style.top = `${parseFloat(child.style.top) - OVERSCROLL_ROOM + room}px`;
        if (room) refitRanges(host);
      }
    }
  };
  // The fill below the drawer can't reach further without extending the range again, so it's
  // continued by shadows, which don't. They take the drawer's background color. Only the browser's
  // own stretch gets to them, which non-dismissible drawers keep.
  const fill = () =>
    content.style.setProperty('--vaul-overscroll-fill', view.getComputedStyle(content).backgroundColor);
  trim();
  if (content.hasAttribute('data-vaul-non-dismissible')) fill();
  const observer = new MutationObserver(trim);
  observer.observe(host, { childList: true });
  return () => {
    observer.disconnect();
    sizes?.disconnect();
    delete host.dataset.vaulClip;
    for (const name of ['scroll-start', 'scroll-range', 'clip-left', 'clip-right'])
      host.style.removeProperty(`--vaul-${name}`);
    content.style.removeProperty('--vaul-overscroll-fill');
  };
}

/** How far outside a drawer its shadow can be seen, in px. At least the 10 the handle needs. */
function shadowReach(shadow: string) {
  const reaches = shadow
    .replace(/\([^)]*\)/g, '')
    .split(',')
    .filter((layer) => !layer.includes('inset'))
    .map((layer) => {
      const [x = 0, y = 0, blur = 0, spread = 0] = (layer.match(/-?[\d.]+(?=px)/g) ?? []).map(Number);
      return Math.max(Math.abs(x), Math.abs(y)) + blur + spread;
    });
  // Taps don't get past it to the page, so the faintest part of a huge one isn't worth it.
  return Math.min(48, Math.max(10, ...reaches));
}

/**
 * Marks the viewport from when it's touched until it has come to rest, as `free` once the finger is
 * gone. See `vaul-hit-area`.
 */
function unclipWhileHeld({ host, view, on }: Viewport) {
  let frame = 0;
  const letGo = () => {
    view.cancelAnimationFrame(frame);
    delete host.dataset.vaulHeld;
  };
  const rest = (event: TouchEvent) => {
    if (event.touches?.length || !('vaulHeld' in host.dataset)) return;
    host.dataset.vaulHeld = 'free';
    let still = 0;
    let last = host.scrollTop;
    const check = () => {
      still = host.scrollTop === last ? still + 1 : 0;
      last = host.scrollTop;
      if (still === 4) letGo();
      else frame = view.requestAnimationFrame(check);
    };
    view.cancelAnimationFrame(frame);
    frame = view.requestAnimationFrame(check);
  };
  on(host, 'touchstart', () => {
    if (!('vaulClip' in host.dataset)) return;
    view.cancelAnimationFrame(frame);
    host.dataset.vaulHeld = '';
  });
  on(view, 'touchend', rest);
  on(view, 'touchcancel', rest);
  return letGo;
}

/**
 * Pulling a natively scrolled drawer past its open position stretches it with Vaul's friction,
 * then lets go of it with Vaul's ease. The browser's own elastic overscroll is turned off for it in
 * CSS: on iOS it gives way far more, and it can't be tuned. The scroll stops at the open position,
 * and only from there does the stretch take over, so the two never move the drawer at once.
 */
function stretchPastOpen({ content, host, view, on }: Viewport) {
  const axis = scrollAxis(content);
  let finger: number | null = null;
  /** Where the touch started, until it's gone far enough to tell which way it goes. */
  let origin: { x: number; y: number } | null = null;
  let scrolled = 0;
  let pull = 0;
  /** The furthest it's been pulled, and how much of that the browser didn't take for a scroll. */
  let peak = 0;
  let slop = 0;
  let back: Animation | null = null;
  // In the viewport's own coordinates the drawer always opens upward, whichever its edge.
  const at = (travel: number) => (travel ? `translateY(${-travel}px)` : '');
  const set = (travel: number) => {
    host.style.transform = at(travel);
  };
  const atOpen = () => host.scrollTop >= host.scrollHeight - host.clientHeight - 1;
  const restoreLayer = snapshotStyles(host, ['will-change']);

  const onStart = (event: TouchEvent) => {
    if (event.touches?.length !== 1 || staysPut(event.target, content, axis.horizontal)) {
      release();
      return;
    }
    // Moving it for the first time otherwise gives it a layer mid-pull, which drops a frame.
    host.style.willChange = 'transform';
    // Caught as it springs back: held where it is.
    const travel = back ? -new DOMMatrix(view.getComputedStyle(host).transform).m42 : 0;
    back?.cancel();
    back = null;
    set(travel);
    pull = peak = undampen(travel);
    slop = atOpen() ? TOUCH_SLOP : 0;
    const touch = event.touches[0];
    finger = axis.along(touch);
    origin = travel ? null : { x: touch.clientX, y: touch.clientY };
    scrolled = host.scrollTop;
  };
  const onMove = (event: TouchEvent) => {
    if (finger === null || event.touches?.length !== 1) return;
    const touch = event.touches[0];
    const now = axis.along(touch);
    if (origin) {
      const x = Math.abs(touch.clientX - origin.x);
      const y = Math.abs(touch.clientY - origin.y);
      const across = axis.horizontal ? y > x : x > y;
      // Scrolling a side drawer's content isn't pulling it, however much the finger drifts.
      if (Math.max(x, y) >= TOUCH_SLOP) origin = null;
      if (across) {
        if (origin) finger = now;
        else release();
        return;
      }
    }
    const delta = now - finger;
    finger = now;
    const moved = Math.max(0, host.scrollTop - scrolled);
    scrolled = host.scrollTop;
    // The move that reaches the open position still scrolled for part of the way.
    if (delta < 0 && (pull > 0 || atOpen())) {
      pull += Math.max(0, -delta - (pull > 0 ? 0 : moved));
      peak = Math.max(peak, pull);
    } else if (delta > 0 && pull > 0) {
      // Back where the browser first noticed the finger, it scrolls again. The stretch is over by
      // then, or the drawer would come down twice as fast for the last of it.
      pull = Math.max(0, pull - delta * Math.min(2, peak / Math.max(1, peak - slop)));
    } else return;
    set(dampen(pull));
  };
  const release = () => {
    origin = null;
    if (finger === null) return;
    finger = null;
    const travel = dampen(pull);
    pull = 0;
    set(0);
    if (!travel || view.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    back = host.animate([{ transform: at(travel) }, { transform: 'translateY(0px)' }], {
      duration: SETTLE_DURATION,
      easing: EASE,
    });
    const done = back;
    back.onfinish = () => {
      if (back === done) back = null;
    };
  };

  listenToTouch(host, on, onStart, onMove, release);
  return () => {
    back?.cancel();
    set(0);
    restoreLayer();
  };
}

/**
 * The transparent area above the sheet belongs to its scroll viewport too.
 * Only block moves for a touch starting out there. Taps still dismiss, and
 * inside gestures are handled by the sheet itself.
 */
function guardOutsideDrag({ host, on }: Viewport) {
  const block = (event: TouchEvent) => {
    if (event.cancelable && event.touches.length === 1) event.preventDefault();
  };
  const clear = () => host.removeEventListener('touchmove', block);
  const start = (event: TouchEvent) => {
    clear();
    if (event.target === host && event.touches?.length === 1) {
      on(host, 'touchmove', block, { passive: false });
    }
  };
  on(host, 'touchstart', start);
  on(host, 'touchend', clear);
  on(host, 'touchcancel', clear);
}

/**
 * When native scrolling takes over it cancels the pointer stream. Observe
 * the sheet's own scroll position passively, never the scrolling form inside.
 * The browser chooses the final snap after touchend, so report the release
 * once that decision is visible, including a controlled refusal.
 */
export function trackNativeDrag(content: HTMLElement, drag: { current: DragCallbacks }) {
  const host = viewportOf(content);
  const view = content.ownerDocument.defaultView;
  if (!host || !view) return;
  let finger: Touch | undefined;
  let dragging = false;
  let released: Touch | undefined;
  let timer = 0;

  const pointer = (touch: Touch, type: 'pointermove' | 'pointerup') => {
    const event = new view.PointerEvent(type, {
      pointerType: 'touch',
      pointerId: touch.identifier,
      isPrimary: true,
      clientX: touch.clientX,
      clientY: touch.clientY,
      screenX: touch.screenX,
      screenY: touch.screenY,
      buttons: type === 'pointermove' ? 1 : 0,
    });
    Object.defineProperty(event, 'target', { value: touch.target });
    return asContentEvent(event, content);
  };
  const finish = () => {
    view.clearTimeout(timer);
    const touch = released;
    released = undefined;
    if (touch) drag.current.onRelease?.(pointer(touch, 'pointerup'), drag.current.open);
  };
  const settle = () => {
    if (!released) return;
    view.clearTimeout(timer);
    timer = view.setTimeout(finish, 0);
  };
  const waitForRest = () => {
    // Older WebKit has no scrollend. There may also be no more motion
    // after a finger is lifted exactly at a stop.
    view.clearTimeout(timer);
    timer = view.setTimeout(finish, 150);
  };
  const start = () => {
    finish();
    finger = undefined;
    dragging = false;
  };
  const move = (event: TouchEvent) => {
    finger = event.touches.length === 1 ? event.touches[0] : undefined;
  };
  const scroll = () => {
    if (released) return waitForRest();
    if (!finger) return;
    dragging = true;
    if (!drag.current.onDrag) return;
    drag.current.onDrag(pointer(finger, 'pointermove'), nativeDragProgress(host, content));
  };
  const end = (event: TouchEvent) => {
    if (dragging && finger) {
      released = event.changedTouches[0] ?? finger;
      waitForRest();
    }
    finger = undefined;
    dragging = false;
  };
  const { on, abort } = eventGroup(view);
  listenToTouch(content, on, start, move, end);
  on(host, 'scroll', scroll);
  on(host, 'scrollend', settle);
  return () => {
    abort();
    finish();
  };
}
