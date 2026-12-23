import { createVelocityTracker } from '@ui-sdk/core/gesture';
import { eventGroup, snapshotStyles, viewportOf } from './dom';
import { asContentEvent, type DragCallbacks } from './drag-core';
import { OVERSCROLL_ROOM, TOOLBAR_BLEED } from './constants';
import { activeTravel } from './spring-keyframes';

/**
 * What only UI SDK's scroll-snap driver needs, the one that moves a drawer by native scrolling on
 * touch screens. It's loaded on its own (see `lazy.ts`), so a page used with a mouse doesn't load
 * it unless one of its drawers asks for `driver="scroll-snap"`.
 */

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

// Project screen coordinates onto the native viewport's scroll axis.
// The attached edge is always the positive end in viewport coordinates.
function scrollAxis(content: HTMLElement) {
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

/** The scroll timeline's computed CSS value can be one frame behind scrollTop. */
function nativeDragProgress(host: HTMLElement, content: HTMLElement) {
  // With snap points the largest stop need not be the content height.
  if (content.dataset.vaulSnapPoints === 'true') {
    return (
      1 - Number(content.ownerDocument.defaultView!.getComputedStyle(content).getPropertyValue('--drawer-progress'))
    );
  }
  const full = host.scrollHeight - host.clientHeight;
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
    for (const marker of markers) marker.style.scrollSnapAlign = 'start';
    skipping = false;
  };
  const start = (event: TouchEvent) => {
    restore();
    markers = [];
    if (event.touches?.length !== 1 || host.scrollTop < host.scrollHeight - host.clientHeight - 1) return;
    // UI SDK lays out a closed marker, the snap points in order, and a non-snapping spacer.
    markers = Array.from(host.children)
      .filter((el): el is HTMLElement => el instanceof HTMLElement && el.style.scrollSnapAlign === 'start')
      .slice(1, -1);
    if (!markers.length) return;
    // Halfway between the first stop and the screen edge, as in the pointer driver.
    closeBelow = (parseFloat(markers[0]!.style.top) + TOOLBAR_BLEED) / 2;
    tracker.reset();
    tracker.add(event.timeStamp, event.touches[0].clientY);
  };
  const move = (event: TouchEvent) => {
    if (!markers.length || event.touches.length !== 1) return;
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
    if (!skipping || tracker.velocity(event.timeStamp) <= 0) return restore();
    view.clearTimeout(timer);
    // Fallback for WebKit versions without scrollend if the swipe didn't dismiss.
    timer = view.setTimeout(restore, 1000);
  };

  const { on, abort } = eventGroup(view);
  listenToTouch(host, on, start, move, end, restore);
  on(host, 'scrollend', restore);
  return () => {
    abort();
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
  const untrim = endAtOpen(viewport);
  // A non-dismissible drawer keeps the browser's elastic overscroll.
  const unstretch = dismissible && stretchPastOpen(viewport);
  catchInPlace(viewport);
  const stop = dismissible && closeOutOfSight(viewport);
  return () => {
    abort();
    untrim?.();
    if (unstretch) unstretch();
    if (stop) stop();
  };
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
    if (!swiped || touching || restore || host.scrollTop > TOOLBAR_BLEED) return;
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
    if (!stop || !event.touches?.length) return;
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
function catchInPlace({ content, host, view, on }: Viewport) {
  const axis = scrollAxis(content);
  const sheet = content.closest<HTMLElement>('[data-vaul-axis]') ?? content;
  let shown: number | null = null;
  const before = () => {
    shown = activeTravel(sheet) ? axis.position() : null;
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
  on(view, 'touchstart', after);
  for (const type of ['touchend', 'touchcancel'] as const) {
    on(view, type, release, { capture: true });
    on(view, type, released);
  }
}

const trimmed = new WeakSet<HTMLElement>();

/**
 * UI SDK's native driver lets a drawer scroll 24px past its open position, then snaps it back. That
 * range ends at the open position here instead, so what lies past it is one motion from the finger
 * to rest, with nothing in between to hand over: Vaul's stretch (`stretchPastOpen`), or for
 * non-dismissible drawers the browser's elastic overscroll.
 */
function endAtOpen({ content, host, view }: Viewport) {
  if (typeof MutationObserver === 'undefined') return;

  // UI SDK marks the end of the scroll range with an element that doesn't snap.
  const trim = () => {
    for (const child of Array.from(host.children)) {
      if (!(child instanceof HTMLElement) || child.style.scrollSnapAlign !== 'none') continue;
      // The last stop is the new end of the range. WebKit uses this to clip the
      // interactive viewport without measuring or writing styles during a drag.
      const last = child.previousElementSibling;
      if (
        content.dataset.vaulSnapPoints === 'true' &&
        last instanceof HTMLElement &&
        view.CSS.supports('-webkit-touch-callout: none')
      ) {
        // The SDK starts a non-dismissible sheet at its first stop, not offscreen.
        // Leave room for the handle's touch target above the top edge.
        const gap = content.style.getPropertyValue('--vaul-gap') || '0px';
        host.style.setProperty('--vaul-scroll-start', `calc(${content.style.top} - ${gap} - 10px)`);
        host.style.setProperty('--vaul-scroll-range', last.style.top);
        host.dataset.vaulClip = '';
      }
      // Reattaching to the same viewport (e.g. Strict Mode) must not subtract twice.
      if (!trimmed.has(child)) {
        trimmed.add(child);
        child.style.top = `${parseFloat(child.style.top) - OVERSCROLL_ROOM}px`;
      }
    }
  };
  // The fill below the drawer can't reach further without extending the range again, so it's
  // continued by shadows, which don't. They take the drawer's background color.
  const fill = () =>
    content.style.setProperty('--vaul-overscroll-fill', view.getComputedStyle(content).backgroundColor);
  trim();
  fill();
  const observer = new MutationObserver(trim);
  observer.observe(host, { childList: true });
  return () => {
    observer.disconnect();
    delete host.dataset.vaulClip;
    host.style.removeProperty('--vaul-scroll-start');
    host.style.removeProperty('--vaul-scroll-range');
    content.style.removeProperty('--vaul-overscroll-fill');
  };
}

/** Vaul's friction: how far the drawer moves for a finger `pull` px past its open position. */
const dampen = (pull: number) => Math.max(0, 8 * (Math.log(pull + 1) - 2));
const undampen = (travel: number) => (travel > 0 ? Math.exp(travel / 8 + 2) - 1 : 0);

/**
 * Whether a touch starting here leaves the drawer where it is: in something inside it that scrolls
 * on its own, or where `touch-action` keeps the browser from panning it, like a text field.
 */
function staysPut(target: EventTarget | null, content: HTMLElement, horizontal: boolean) {
  const view = content.ownerDocument.defaultView!;
  const scrolls = (overflow: string) => overflow === 'auto' || overflow === 'scroll';
  const pans = (action: string) =>
    action === 'auto' ||
    action === 'manipulation' ||
    (horizontal ? /pan-(x|left|right)/ : /pan-(y|up|down)/).test(action);
  for (let el = target instanceof Element ? target : null; el && el !== content; el = el.parentElement) {
    const style = view.getComputedStyle(el);
    if (scrolls(style.overflowY) && el.scrollHeight > el.clientHeight + 1) return true;
    if (scrolls(style.overflowX) && el.scrollWidth > el.clientWidth + 1) return true;
    if (!pans(style.touchAction)) return true;
  }
  return false;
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
  let pull = 0;
  let back: Animation | null = null;
  // In the viewport's own coordinates the drawer always opens upward, whichever its edge.
  const at = (travel: number) => (travel ? `translateY(${-travel}px)` : '');
  const set = (travel: number) => {
    host.style.transform = at(travel);
  };
  const atOpen = () => host.scrollTop >= host.scrollHeight - host.clientHeight - 1;

  const onStart = (event: TouchEvent) => {
    if (event.touches?.length !== 1 || staysPut(event.target, content, axis.horizontal)) {
      release();
      return;
    }
    // Caught as it springs back: held where it is.
    const travel = back ? -new DOMMatrix(view.getComputedStyle(host).transform).m42 : 0;
    back?.cancel();
    back = null;
    set(travel);
    pull = undampen(travel);
    finger = axis.along(event.touches[0]);
  };
  const onMove = (event: TouchEvent) => {
    if (finger === null || event.touches?.length !== 1) return;
    const now = axis.along(event.touches[0]);
    const delta = now - finger;
    finger = now;
    if (delta < 0 && (pull > 0 || atOpen())) pull -= delta;
    else if (delta > 0 && pull > 0) pull = Math.max(0, pull - delta);
    else return;
    set(dampen(pull));
  };
  const release = () => {
    if (finger === null) return;
    finger = null;
    const travel = dampen(pull);
    pull = 0;
    set(0);
    if (!travel || view.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    back = host.animate([{ transform: at(travel) }, { transform: 'translateY(0px)' }], {
      duration: 500,
      easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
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
