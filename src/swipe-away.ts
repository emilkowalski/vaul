import type * as React from 'react';
import { viewportOf } from './dom';
import { asContentEvent, type DragCallbacks } from './drag-callbacks';
import { scrollRangeEnds } from './spring-keyframes';

/**
 * What only UI SDK's scroll-snap driver needs, the one that moves a drawer by native scrolling on
 * touch screens. It's loaded on its own (see `lazy.ts`), so a page used with a mouse doesn't load
 * it unless one of its drawers asks for `driver="scroll-snap"`.
 */

/** How far below the screen UI SDK's scroll-snap driver parks a closed drawer, in px. */
const PARKED = 120;
/** How far UI SDK's scroll-snap driver lets a drawer scroll past its open position. */
const OVERSCROLL_ROOM = 24;

// Project screen coordinates onto the native viewport's scroll axis.
// The attached edge is always the positive end in viewport coordinates.
function scrollAxis(content: HTMLElement) {
  const edge = content.dataset.vaulDrawerDirection;
  const horizontal = edge === 'left' || edge === 'right';
  const sign = edge === 'top' || edge === 'left' ? -1 : 1;
  return {
    along: (touch: Touch) => sign * (horizontal ? touch.clientX : touch.clientY),
    across: (touch: Touch) => (horizontal ? touch.clientY : touch.clientX),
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
  const full = host.scrollHeight - host.clientHeight;
  const height = scrollAxis(content).size();
  // With snap points the largest stop need not be the content height.
  if (content.dataset.vaulSnapPoints === 'true') {
    return (
      1 - Number(content.ownerDocument.defaultView!.getComputedStyle(content).getPropertyValue('--drawer-progress'))
    );
  }
  return height ? Math.max(0, Math.min(1, (full - host.scrollTop) / height)) : 0;
}

/**
 * Closes a natively scrolled drawer once it's swiped out of sight. On iOS, UI SDK waits for the
 * scroll to come to rest out there, which takes a while, and until then the drawer is still open:
 * the next swipe up pulls it back from below the screen.
 */
export function closeOutOfSight(content: HTMLElement) {
  const host = viewportOf(content);
  const view = host?.ownerDocument.defaultView;
  if (!host || !view) return () => {};

  let touching = false;
  let swiped = false;
  let timer = 0;
  let settling = 0;
  let restore = () => {};

  const check = () => {
    if (!swiped || touching || timer || content.dataset.driver !== 'scroll-snap' || host.scrollTop > PARKED) return;
    // At its lowest snap point rather than out of sight, if it can't be dismissed.
    const edge = content.dataset.vaulDrawerDirection;
    const axis = scrollAxis(content);
    const boundary = edge === 'top' || edge === 'left' ? 0 : axis.horizontal ? view.innerWidth : view.innerHeight;
    if (axis.position() < boundary - PARKED) return;
    // It can't be caught again, nor drift on, and its last stretch is done: UI SDK sees that it's
    // out of view and closes it.
    const { overflowY, pointerEvents } = host.style;
    host.style.overflowY = 'hidden';
    host.style.pointerEvents = 'none';
    host.scrollTop = 0;
    host.dispatchEvent(new Event('scrollend'));
    restore = () => {
      host.style.overflowY = overflowY;
      host.style.pointerEvents = pointerEvents;
    };
    // Still open by now, if its owner refused, so UI SDK brought it back.
    timer = view.setTimeout(() => {
      timer = 0;
      swiped = false;
      restore();
    }, 500);
  };
  const onMove = () => {
    touching = true;
    swiped = true;
  };
  const onEnd = (event: TouchEvent) => {
    touching = event.touches.length > 0;
    // After UI SDK's own handlers have seen the finger lift.
    settling = view.setTimeout(check);
  };
  const onStart = () => {
    touching = true;
  };

  host.addEventListener('touchstart', onStart, { passive: true });
  host.addEventListener('touchmove', onMove, { passive: true });
  host.addEventListener('touchend', onEnd, { passive: true });
  host.addEventListener('touchcancel', onEnd, { passive: true });
  host.addEventListener('scroll', check, { passive: true });
  return () => {
    host.removeEventListener('touchstart', onStart);
    host.removeEventListener('touchmove', onMove);
    host.removeEventListener('touchend', onEnd);
    host.removeEventListener('touchcancel', onEnd);
    host.removeEventListener('scroll', check);
    view.clearTimeout(timer);
    view.clearTimeout(settling);
    if (timer) restore();
  };
}

/**
 * Touching a drawer as it opens catches it where UI SDK has it, which isn't quite where it's shown:
 * it's set to rise from the screen's edge rather than from below it (see `mixTranslate`).
 */
export function catchInPlace(content: HTMLElement) {
  const host = viewportOf(content);
  const view = host?.ownerDocument.defaultView;
  if (!host || !view) return () => {};

  const axis = scrollAxis(content);
  const sheet = content.closest<HTMLElement>('[data-vaul-axis]') ?? content;
  let shown: number | null = null;
  const before = () => {
    const moving = content.dataset.driver === 'scroll-snap' && sheet.getAnimations?.().length;
    shown = moving ? axis.position() : null;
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
  view.addEventListener('touchstart', before, { capture: true, passive: true });
  view.addEventListener('touchstart', after, { passive: true });
  return () => {
    view.removeEventListener('touchstart', before, true);
    view.removeEventListener('touchstart', after);
  };
}

/**
 * UI SDK's native driver lets a drawer scroll 24px past its open position, then snaps it back. That
 * range ends at the open position here instead, so what lies past it is one motion from the finger
 * to rest, with nothing in between to hand over: Vaul's stretch (`stretchPastOpen`), or for
 * non-dismissible drawers the browser's elastic overscroll.
 */
export function endAtOpen(content: HTMLElement) {
  const host = viewportOf(content);
  if (!host || typeof MutationObserver === 'undefined') return;
  const view = host.ownerDocument.defaultView!;
  const trimmed = new WeakSet<HTMLElement>();
  // UI SDK marks the end of the scroll range with an element that doesn't snap.
  const trim = () => {
    for (const child of Array.from(host.children)) {
      if (!(child instanceof HTMLElement) || trimmed.has(child) || child.style.scrollSnapAlign !== 'none') continue;
      trimmed.add(child);
      child.style.top = `${parseFloat(child.style.top) - OVERSCROLL_ROOM}px`;
    }
  };
  // The fill below the drawer can't reach further without extending the range again, so it's
  // continued by shadows, which don't. They take the drawer's background color.
  const fill = () =>
    content.style.setProperty('--vaul-overscroll-fill', view.getComputedStyle(content).backgroundColor);
  // What follows the drawer, like the overlay and the scaled background, maps the scroll range as
  // UI SDK set it up, to its old end, so the range they map is put back there. Relative to the
  // range, so it holds as that changes, with the keyboard say. Vaul's parts take it as UI SDK makes
  // their animations, which matters at a snap point between the ends: 24px off is 3% dimming where
  // there should be none. Anything else of UI SDK's takes it before a drag.
  const end = `calc(100% + ${OVERSCROLL_ROOM}px)`;
  scrollRangeEnds.set(host, end);
  const retime = () => {
    for (const animation of host.ownerDocument.getAnimations()) {
      const timeline = animation.timeline as (AnimationTimeline & { source?: Element | null }) | null;
      if (timeline?.source !== host || !('rangeEnd' in animation)) continue;
      (animation as Animation & { rangeEnd: string }).rangeEnd = end;
    }
  };
  let retimed = false;
  const onScroll = () => {
    if (!retimed) retime();
    retimed = true;
  };
  const onRest = () => {
    retimed = false;
  };
  trim();
  fill();
  const observer = new MutationObserver(trim);
  observer.observe(host, { childList: true });
  // Before a drag moves anything: the effects are made anew each time the drawer comes to rest.
  host.addEventListener('touchstart', retime, { capture: true, passive: true });
  host.addEventListener('scroll', onScroll, { passive: true });
  host.addEventListener('scrollend', onRest);
  return () => {
    observer.disconnect();
    scrollRangeEnds.delete(host);
    host.removeEventListener('touchstart', retime, true);
    host.removeEventListener('scroll', onScroll);
    host.removeEventListener('scrollend', onRest);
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
export function stretchPastOpen(content: HTMLElement) {
  const host = viewportOf(content);
  const view = host?.ownerDocument.defaultView;
  if (!host || !view) return;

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
    if (event.touches.length !== 1 || staysPut(event.target, content, axis.horizontal)) {
      finger = null;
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
    if (finger === null || event.touches.length !== 1) return;
    const now = axis.along(event.touches[0]);
    const delta = now - finger;
    finger = now;
    if (delta < 0 && (pull > 0 || atOpen())) pull -= delta;
    else if (delta > 0 && pull > 0) pull = Math.max(0, pull - delta);
    else return;
    set(dampen(pull));
  };
  const onEnd = (event: TouchEvent) => {
    if (finger === null || event.touches.length > 0) return;
    finger = null;
    const travel = dampen(pull);
    pull = 0;
    if (!travel) return set(0);
    set(0);
    back = host.animate([{ transform: at(travel) }, { transform: 'translateY(0px)' }], {
      duration: 500,
      easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
    });
    const done = back;
    back.onfinish = () => {
      if (back === done) back = null;
    };
  };

  host.addEventListener('touchstart', onStart, { passive: true });
  host.addEventListener('touchmove', onMove, { passive: true });
  host.addEventListener('touchend', onEnd, { passive: true });
  host.addEventListener('touchcancel', onEnd, { passive: true });
  return () => {
    host.removeEventListener('touchstart', onStart);
    host.removeEventListener('touchmove', onMove);
    host.removeEventListener('touchend', onEnd);
    host.removeEventListener('touchcancel', onEnd);
    back?.cancel();
    set(0);
  };
}

/**
 * The transparent area above the sheet belongs to its scroll viewport too.
 * Only block moves for a touch starting out there. Taps still dismiss, and
 * inside gestures are handled by the sheet itself.
 */
export function guardOutsideDrag(content: HTMLElement) {
  const host = viewportOf(content);
  if (!host) return;
  const block = (event: TouchEvent) => {
    if (event.cancelable && event.touches.length === 1) event.preventDefault();
  };
  const clear = () => host.removeEventListener('touchmove', block);
  const start = (event: TouchEvent) => {
    clear();
    if (content.dataset.driver === 'scroll-snap' && event.target === host && event.touches.length === 1) {
      host.addEventListener('touchmove', block, { passive: false });
    }
  };
  host.addEventListener('touchstart', start, { passive: true });
  host.addEventListener('touchend', clear);
  host.addEventListener('touchcancel', clear);
  return () => {
    clear();
    host.removeEventListener('touchstart', start);
    host.removeEventListener('touchend', clear);
    host.removeEventListener('touchcancel', clear);
  };
}

/**
 * When native scrolling takes over it cancels the pointer stream. Observe
 * the sheet's own scroll position passively, never the scrolling form inside.
 * The browser chooses the final snap after touchend, so report the release
 * once that decision is visible, including a controlled refusal.
 */
export function trackNativeDrag(content: HTMLElement, drag: React.RefObject<DragCallbacks>) {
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
  content.addEventListener('touchstart', start, { passive: true });
  content.addEventListener('touchmove', move, { passive: true });
  content.addEventListener('touchend', end, { passive: true });
  content.addEventListener('touchcancel', end, { passive: true });
  host.addEventListener('scroll', scroll, { passive: true });
  host.addEventListener('scrollend', settle);
  return () => {
    content.removeEventListener('touchstart', start);
    content.removeEventListener('touchmove', move);
    content.removeEventListener('touchend', end);
    content.removeEventListener('touchcancel', end);
    host.removeEventListener('scroll', scroll);
    host.removeEventListener('scrollend', settle);
    finish();
  };
}
