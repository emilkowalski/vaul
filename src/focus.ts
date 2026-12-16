import * as React from 'react';
import { containsDeep, deepActiveElement } from './dom';
import { useIsomorphicLayoutEffect } from './utils';

/**
 * Where focus goes as a drawer opens and closes, with Radix's `onOpenAutoFocus` and
 * `onCloseAutoFocus` on top of UI SDK's `initialFocus` and `finalFocus`.
 *
 * Opening focuses the drawer itself, so a touch open keeps the on-screen keyboard down, unless
 * `autoFocus` asks for its first field. A field React's own `autoFocus` already focused keeps it.
 * Closing returns focus to the trigger, as UI SDK does, or to what had focus before.
 */

type Options = {
  content: React.RefObject<HTMLElement | null>;
  /** The content element as rendered, which outlives `content` for a handler run after removal. */
  element: HTMLElement | null;
  open: boolean;
  autoFocus: boolean;
  modal: boolean | 'trap-focus';
  initialFocus: unknown;
  finalFocus: unknown;
  onOpenAutoFocus: ((event: Event) => void) | undefined;
  onCloseAutoFocus: ((event: Event) => void) | undefined;
};

export function useFocus<Initial, Final>({
  content,
  element,
  open,
  autoFocus,
  modal,
  initialFocus,
  finalFocus,
  onOpenAutoFocus,
  onCloseAutoFocus,
}: Options & { initialFocus: Initial; finalFocus: Final }) {
  const resolvedInitialFocus =
    initialFocus ??
    (onOpenAutoFocus
      ? () => {
          const event = dispatchOn(content.current, 'vaul.openAutoFocus', onOpenAutoFocus);
          // Passing any function makes UI SDK treat focus as chosen, so the default is spelled out.
          if (event.defaultPrevented) {
            // The handler may have focused something itself; keep that. A page element only when the
            // page stays usable, since a modal drawer's page is about to go inert.
            const active = deepActiveElement();
            const kept =
              active instanceof HTMLElement &&
              active !== document.body &&
              (containsDeep(content.current, active) || modal !== true);
            return kept ? keepSelection(active) : content.current;
          }
          return autoFocus ? firstFocusable(content.current) : content.current;
        }
      : autoFocus
      ? () => firstFocusable(content.current)
      : // v1 left focus where it was. A modal drawer makes the page inert, so the closest is the
        // drawer itself, not its first field. A non-modal one too: UI SDK only closes it on Escape
        // while focus is inside.
        () => {
          const active = deepActiveElement();
          const keep = active instanceof HTMLElement && containsDeep(content.current, active);
          return keep ? keepSelection(active) : content.current;
        });

  // Radix's `onCloseAutoFocus` runs once the drawer has closed and the page is usable again, so
  // the handler can focus something on the page; `preventDefault()` leaves focus where it is. UI
  // SDK's own focus return is turned off for it, and Vaul returns focus to the trigger itself.
  const closeAutoFocus = React.useRef(onCloseAutoFocus);
  closeAutoFocus.current = onCloseAutoFocus;
  const finalFocusRef = React.useRef(finalFocus);
  finalFocusRef.current = finalFocus;
  // Starts closed, so a drawer that mounts open records what had focus too.
  const wasOpen = React.useRef(false);
  // What had focus before opening, for drawers opened without a `Drawer.Trigger`.
  const focusedBefore = React.useRef<HTMLElement | null>(null);
  // The last content element, for a handler run after it was removed.
  const lastContent = React.useRef<HTMLElement | null>(null);
  if (element) lastContent.current = element;

  useIsomorphicLayoutEffect(() => {
    const closing = wasOpen.current && !open;
    if (open && !wasOpen.current) {
      const active = deepActiveElement();
      focusedBefore.current =
        active instanceof HTMLElement && active !== document.body && !containsDeep(content.current, active)
          ? active
          : null;
    }
    wasOpen.current = open;
    const el = content.current;
    if (!closing || !closeAutoFocus.current || finalFocusRef.current !== undefined || !el) return;
    const hadFocus = focusIsWithin(el);
    const timer = setTimeout(() => {
      const event = dispatchOn(el, 'vaul.closeAutoFocus', closeAutoFocus.current);
      if (!event.defaultPrevented && hadFocus && focusIsWithin(el)) returnFocus(el, focusedBefore.current);
    });
    return () => clearTimeout(timer);
  }, [open]);

  // Unmounted while open, like a drawer removed by a route change: Radix still ran the handler.
  const mounted = React.useRef(false);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Strict Mode replays effects right away; only a real unmount leaves it unmounted.
      queueMicrotask(() => {
        if (mounted.current || !wasOpen.current) return;
        if (!closeAutoFocus.current || finalFocusRef.current !== undefined) return;
        const el = lastContent.current;
        const event = dispatchOn(el, 'vaul.closeAutoFocus', closeAutoFocus.current);
        if (!event.defaultPrevented && el && focusIsWithin(el)) returnFocus(el, focusedBefore.current);
      });
    };
  }, []);

  // Closing into another dialog, like an alert opened from the drawer, leaves focus there.
  const keepNextDialog = React.useCallback(() => {
    const active = deepActiveElement();
    if (!(active instanceof HTMLElement) || containsDeep(lastContent.current, active)) return null;
    return active.closest('dialog, [role="dialog"], [role="alertdialog"]') ? active : null;
  }, []);

  return {
    initialFocus: resolvedInitialFocus,
    finalFocus: finalFocus ?? (onCloseAutoFocus ? ('none' as const) : keepNextDialog),
  };
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable]:not([contenteditable="false"])';

/** Like Radix, a focus event is dispatched on the content, so handlers see it as `event.target`. */
function dispatchOn(target: HTMLElement | null, type: string, handler: ((event: Event) => void) | undefined) {
  const event = new Event(type, { cancelable: true });
  if (!handler) return event;
  if (!target) {
    handler(event);
    return event;
  }
  target.addEventListener(type, handler, { once: true });
  target.dispatchEvent(event);
  target.removeEventListener(type, handler);
  return event;
}

/** The inputs UI SDK selects the text of as it focuses them, when they're filled. */
const SELECTED_ON_FOCUS = new Set(['text', 'search', 'url', 'tel', 'email', 'password']);

/**
 * For a field that already has focus: UI SDK selects a filled field's text right after focusing
 * it, which would replace what's typed next. That one `select()` call, made right away, is
 * skipped; it also covers fields like `email` that have no selection to save and put back. Any
 * later call, like one an `onOpenAutoFocus` handler queued, selects as usual.
 */
function keepSelection(el: HTMLElement) {
  const selects =
    el instanceof HTMLInputElement &&
    SELECTED_ON_FOCUS.has(el.type) &&
    !!el.value &&
    el.getAttribute('aria-expanded') !== 'true' &&
    !Object.prototype.hasOwnProperty.call(el, 'select');
  if (!selects) return el;
  const restore = () => delete (el as { select?: unknown }).select;
  el.select = restore;
  queueMicrotask(restore);
  return el;
}

/** Whether focus is in the drawer, or was lost with it. */
function focusIsWithin(content: HTMLElement) {
  const active = deepActiveElement();
  return !active || active === document.body || containsDeep(content, active);
}

/** Focus the trigger, as UI SDK would, or else what had focus before the drawer opened. */
function returnFocus(content: HTMLElement, before: HTMLElement | null) {
  const selector = content.id ? `[aria-controls="${CSS.escape(content.id)}"]` : null;
  const root = content.getRootNode();
  const trigger = selector
    ? document.querySelector<HTMLElement>(selector) ??
      (root instanceof ShadowRoot ? root.querySelector<HTMLElement>(selector) : null)
    : null;
  const target = trigger ?? (before?.isConnected ? before : null);
  target?.focus({ preventScroll: true });
}

/** The first element in the drawer that can take focus, skipping hidden ones. */
function firstFocusable(container: HTMLElement | null) {
  const candidates = Array.from(container?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []);
  const visible = (el: HTMLElement) =>
    el.checkVisibility ? el.checkVisibility({ visibilityProperty: true }) : el.getClientRects().length > 0;
  // `:disabled` also covers fields inside a disabled `<fieldset>`.
  return candidates.find((el) => visible(el) && !el.matches(':disabled')) ?? container;
}
