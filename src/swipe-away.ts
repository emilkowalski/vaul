/** How far below the screen UI SDK's scroll-snap driver parks a closed drawer, in px. */
const PARKED = 120;

/**
 * Closes a natively scrolled drawer once it's swiped out of sight. On iOS, UI SDK waits for the
 * scroll to come to rest out there, which takes a while, and until then the drawer is still open:
 * the next swipe up pulls it back from below the screen.
 */
export function closeOutOfSight(content: HTMLElement) {
  const host = content.closest<HTMLElement>('[data-slot="drawer-viewport"]');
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
    if (content.getBoundingClientRect().top - host.getBoundingClientRect().top < view.innerHeight - PARKED) return;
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
  const host = content.closest<HTMLElement>('[data-slot="drawer-viewport"]');
  const view = host?.ownerDocument.defaultView;
  if (!host || !view) return () => {};

  let shown: number | null = null;
  const before = () => {
    const moving = content.dataset.driver === 'scroll-snap' && content.getAnimations?.().length;
    shown = moving ? content.getBoundingClientRect().top : null;
  };
  const after = () => {
    if (shown === null) return;
    const shift = content.getBoundingClientRect().top - shown;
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
