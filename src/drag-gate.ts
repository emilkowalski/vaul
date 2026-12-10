/**
 * UI SDK decides whether a press can drag the drawer from `closest('[data-drawer-no-drag]')`
 * on the pressed element, when the press starts, in its own document-level listeners. Window
 * capture listeners run before those, so this is where Vaul's opt-outs are translated:
 *
 * - `data-vaul-no-drag` on any element becomes `data-drawer-no-drag`.
 * - With `handleOnly`, the content itself carries `data-drawer-no-drag`, and it's lifted only
 *   for a press that starts on the handle, until that press either moves or ends.
 */

const NO_DRAG = 'data-drawer-no-drag';
const START_EVENTS = ['pointerdown', 'touchstart'] as const;
const END_EVENTS = ['pointermove', 'touchmove', 'pointerup', 'touchend', 'pointercancel', 'touchcancel'] as const;

let users = 0;
let lifted: Element | null = null;
let restoreTimer = 0;

function restore() {
  window.clearTimeout(restoreTimer);
  if (lifted) {
    lifted.setAttribute(NO_DRAG, '');
    lifted = null;
  }
  END_EVENTS.forEach((type) => window.removeEventListener(type, restore, true));
}

function onStart(event: Event) {
  const target = event.target;
  if (!(target instanceof Element)) return;

  const content = target.closest('[data-vaul-drawer]');
  if (!content) return;

  const optedOut = target.closest('[data-vaul-no-drag]');
  if (optedOut && content.contains(optedOut) && !optedOut.hasAttribute(NO_DRAG)) {
    optedOut.setAttribute(NO_DRAG, '');
  }

  // `pointerdown` and `touchstart` both start a touch press; the second one finds it already lifted.
  if (lifted) return;

  const handle = target.closest('[data-vaul-handle]');
  if (handle && content.hasAttribute('data-vaul-handle-only') && content.hasAttribute(NO_DRAG)) {
    content.removeAttribute(NO_DRAG);
    lifted = content;
    // Wait a task so a touch press's `touchstart`, which follows its `pointerdown`, still sees the
    // lift. Then put the attribute back on the next move or end, or after a second regardless.
    window.setTimeout(() => {
      if (lifted !== content) return;
      END_EVENTS.forEach((type) => window.addEventListener(type, restore, true));
    });
    restoreTimer = window.setTimeout(restore, 1000);
  }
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
