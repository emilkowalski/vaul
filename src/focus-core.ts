import type { DrawerContentProps, DrawerController, SnapPoint as PrimitiveSnapPoint } from '@ui-sdk/core/drawer';
import type { SnapPoint } from './core-types';
import { containsDeep, deepActiveElement, dispatchOn, viewportOf } from './dom';
import { toPrimitive } from './snap-points';

export type FocusOptions = Pick<DrawerContentProps, 'initialFocus' | 'finalFocus'> & {
  autoFocus?: boolean;
  modal?: boolean | 'trap-focus';
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
};

type ContentRef = { current: HTMLElement | null };

/** Focus the drawer itself to keep the on-screen keyboard down, unless a field already has focus. */
function openFocus(content: ContentRef, { autoFocus, modal = true, onOpenAutoFocus }: FocusOptions) {
  if (onOpenAutoFocus) {
    const prevented = dispatchOn(
      content.current,
      new Event('vaul.openAutoFocus', { cancelable: true }),
      onOpenAutoFocus,
    );
    // Passing a function makes UI SDK treat focus as chosen, so spell out the default.
    if (!prevented) return autoFocus ? firstFocusable(content.current) : content.current;
  } else if (autoFocus) {
    return firstFocusable(content.current);
  }

  // Keep the handler's choice, including an element on the page if it won't go inert.
  // Without a handler, only keep focus inside. UI SDK needs it there for Escape.
  const active = deepActiveElement();
  const keep =
    active instanceof HTMLElement &&
    (containsDeep(content.current, active) || (onOpenAutoFocus && modal !== true && active !== document.body));
  return keep ? keepSelection(active) : content.current;
}

/** Layer Radix's auto-focus events over UI SDK's initial and final focus targets. */
export function createFocus(
  content: ContentRef,
  read: () => FocusOptions,
): {
  readonly initialFocus: DrawerContentProps['initialFocus'];
  readonly finalFocus: DrawerContentProps['finalFocus'];
  setOpen(open: boolean): void;
  destroy(): void;
} {
  let wasOpen = false;
  let focusedBefore: HTMLElement | null = null;
  let mount = 0;

  // Closing into another dialog, like an alert opened from the drawer, leaves focus there.
  const keepNextDialog = () => {
    const active = deepActiveElement();
    if (!(active instanceof HTMLElement) || containsDeep(content.current, active)) return null;
    return active.closest('dialog, [role="dialog"], [role="alertdialog"]') ? active : null;
  };

  function setOpen(open: boolean) {
    mount++;
    if (open === wasOpen) return;
    wasOpen = open;
    const el = content.current;
    if (open) {
      // Remember what had focus for drawers opened without a trigger, including those mounted open.
      const active = deepActiveElement();
      focusedBefore =
        active instanceof HTMLElement && active !== document.body && !containsDeep(el, active) ? active : null;
      return;
    }

    const { onCloseAutoFocus, finalFocus } = read();
    if (!onCloseAutoFocus || finalFocus !== undefined || !el) return;
    const hadFocus = focusIsWithin(el);
    // Wait until the page is usable again. A native swipe can unmount content in this same
    // commit, so keep its element and deliver the callback unless the drawer opened again.
    setTimeout(() => {
      if (wasOpen) return;
      closeFocus(el, read().onCloseAutoFocus, focusedBefore, hadFocus);
    });
  }

  function destroy() {
    if (!wasOpen) return;
    const { onCloseAutoFocus, finalFocus } = read();
    if (!onCloseAutoFocus || finalFocus !== undefined) return;
    // Capture the element before its ref clears. A synchronous remount (including Strict
    // Mode effect replay) calls setOpen again and cancels this unmount.
    const el = content.current;
    const currentMount = mount;
    queueMicrotask(() => {
      if (mount !== currentMount || !wasOpen) return;
      wasOpen = false;
      closeFocus(el, read().onCloseAutoFocus, focusedBefore, true);
    });
  }

  return {
    get initialFocus() {
      const options = read();
      return options.initialFocus ?? (() => openFocus(content, options));
    },
    get finalFocus() {
      const { finalFocus, onCloseAutoFocus } = read();
      // When a close callback runs, Vaul returns focus itself unless the handler prevents it.
      return finalFocus ?? (onCloseAutoFocus ? ('none' as const) : keepNextDialog);
    },
    setOpen,
    destroy,
  };
}

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable]:not([contenteditable="false"])';

function closeFocus(
  el: HTMLElement | null,
  handler: FocusOptions['onCloseAutoFocus'],
  before: HTMLElement | null,
  hadFocus: boolean,
) {
  if (!handler) return;
  const prevented = dispatchOn(el, new Event('vaul.closeAutoFocus', { cancelable: true }), handler);
  if (!prevented && hadFocus && el && focusIsWithin(el)) returnFocus(el, before);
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
  return candidates.find((el) => !el.matches(':disabled') && !el.closest('[inert]') && visible(el)) ?? container;
}

/** Keep keyboard focus visible even when the owner refuses a larger snap point. */
export function revealFocus(content: HTMLElement, controller: DrawerController, largest: SnapPoint) {
  const point = toPrimitive(largest) as PrimitiveSnapPoint;
  let visibility: IntersectionObserver | undefined;
  let visible = false;
  const stop = () => {
    visible = false;
    visibility?.disconnect();
    visibility?.takeRecords();
  };
  const reveal = (event: FocusEvent) => {
    const target = event.target;
    if (
      !(target instanceof HTMLElement) ||
      target === content ||
      !target.matches(':focus-visible') ||
      content.hasAttribute('data-expanded')
    )
      return;
    if (content.dataset.driver === 'scroll-snap') {
      // Tab scrolls the native viewport, sometimes after focusin on WebKit.
      // Only return focus if a control that came into view disappears below
      // the screen when the drawer springs back to the owner's stop.
      if (typeof IntersectionObserver === 'undefined') return;
      visibility ??= new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible = true;
          else if (
            visible &&
            // WebKit can report the old, clipped position once more after expansion was accepted.
            controller.getSnapPoint() !== point &&
            entry.boundingClientRect.top >= content.ownerDocument.documentElement.clientHeight &&
            deepActiveElement(content.ownerDocument) === entry.target
          ) {
            content.focus({ preventScroll: true });
          }
        }
      });
      visibility.observe(target);
      return;
    }
    if (content.dataset.driver !== 'pointer') return;
    const frame = viewportOf(content)?.getBoundingClientRect();
    if (!frame) return;
    const rect = target.getBoundingClientRect();
    if (rect.top >= frame.top && rect.left >= frame.left && rect.right <= frame.right && rect.bottom <= frame.bottom)
      return;
    if (controller.getSnapPoint() === point) return;
    controller.setSnapPoint(point, { event });
    // If the owner declined expansion, keep focus on a visible part of the sheet.
    queueMicrotask(() => {
      if (deepActiveElement(content.ownerDocument) === target && controller.getSnapPoint() !== point) {
        content.focus({ preventScroll: true });
      }
    });
  };
  content.addEventListener('focusin', reveal);
  content.addEventListener('focusout', stop);
  return () => {
    stop();
    content.removeEventListener('focusin', reveal);
    content.removeEventListener('focusout', stop);
  };
}
