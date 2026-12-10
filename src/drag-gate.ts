import { originalTarget } from './events';

/**
 * UI SDK decides whether a press can drag the drawer from `closest('[data-drawer-no-drag]')`
 * on the pressed element, when the press starts, in its own document-level listeners. Window
 * capture listeners run before those, so this is where Vaul's opt-outs are translated:
 *
 * - `data-vaul-no-drag` on any element becomes `data-drawer-no-drag` for that one press, so
 *   removing `data-vaul-no-drag` later makes the element draggable again.
 * - With `handleOnly`, the content itself carries `data-drawer-no-drag`, and it's lifted only
 *   for a press that starts on the handle.
 *
 * Both are undone on the press's next move or end, or after a second regardless.
 */

const NO_DRAG = 'data-drawer-no-drag';
const START_EVENTS = ['pointerdown', 'touchstart'] as const;
const END_EVENTS = ['pointermove', 'touchmove', 'pointerup', 'touchend', 'pointercancel', 'touchcancel'] as const;

let users = 0;
/** The changes made for the current press, undone when it moves or ends. */
let undo: Array<() => void> = [];
let restoreTimer = 0;
let listening = false;

function restore() {
  window.clearTimeout(restoreTimer);
  undo.forEach((fn) => fn());
  undo = [];
  if (listening) {
    END_EVENTS.forEach((type) => window.removeEventListener(type, restore, true));
    listening = false;
  }
}

/** Undo this press's changes on its next move or end. */
function scheduleRestore() {
  window.clearTimeout(restoreTimer);
  restoreTimer = window.setTimeout(restore, 1000);
  // Wait a task so a touch press's `touchstart`, which follows its `pointerdown`, still sees the
  // changes.
  window.setTimeout(() => {
    if (listening || undo.length === 0) return;
    listening = true;
    END_EVENTS.forEach((type) => window.addEventListener(type, restore, true));
  });
}

function onStart(event: Event) {
  const target = originalTarget(event);
  if (!(target instanceof Element)) return;

  const content = target.closest('[data-vaul-drawer]');
  if (!content) return;

  // `pointerdown` and `touchstart` both start a touch press; the second one finds it prepared.
  if (undo.length > 0) return;

  const optedOut = target.closest('[data-vaul-no-drag]');
  if (optedOut && content.contains(optedOut) && !optedOut.hasAttribute(NO_DRAG)) {
    optedOut.setAttribute(NO_DRAG, '');
    undo.push(() => optedOut.removeAttribute(NO_DRAG));
  }

  const handle = target.closest('[data-vaul-handle]');
  if (handle && content.hasAttribute('data-vaul-handle-only') && content.hasAttribute(NO_DRAG)) {
    content.removeAttribute(NO_DRAG);
    // Only put it back while handle-only is still on.
    undo.push(() => content.hasAttribute('data-vaul-handle-only') && content.setAttribute(NO_DRAG, ''));
  }

  if (undo.length > 0) scheduleRestore();
}

/** Starts the window listeners while at least one drawer's content is mounted. */
export function retainDragGate() {
  if (users++ === 0) {
    START_EVENTS.forEach((type) => window.addEventListener(type, onStart, { capture: true, passive: true }));
  }
  return () => {
    if (--users === 0) {
      START_EVENTS.forEach((type) => window.removeEventListener(type, onStart, true));
      restore();
    }
  };
}
