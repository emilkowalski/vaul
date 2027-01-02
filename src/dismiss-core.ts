import type { DrawerOpenChangeReason } from '@ui-sdk/core/drawer';
import { closestInPath, dispatchOn, eventGroup, originalTarget } from './dom';
import type { FocusOutsideEvent, PointerDownOutsideEvent } from './core-types';

/**
 * Radix's `onEscapeKeyDown`, `onPointerDownOutside`, `onFocusOutside` and `onInteractOutside`.
 * They run as the event happens, for the topmost open drawer, before UI SDK applies `dismissible`
 * or `modal`, like Radix: so they run even when the drawer won't close. Whether one called
 * `preventDefault()` is recorded per event, so the close UI SDK asks for next can be refused.
 */
export type DismissHandlers = {
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  onPointerDownOutside?: (event: PointerDownOutsideEvent) => void;
  onFocusOutside?: (event: FocusOutsideEvent) => void;
  onInteractOutside?: (event: PointerDownOutsideEvent | FocusOutsideEvent) => void;
  prevented: WeakMap<Event, boolean>;
  /** What the callbacks decided for the last outside `pointerdown`, which a press's later events share. */
  lastPress?: boolean;
};

/**
 * Whether a callback prevented this close. The callbacks normally ran already, as the event
 * happened (see `attachDismissCallbacks`); if UI SDK got to the event first, they run now.
 */
export function dismissalPrevented(
  handlers: DismissHandlers,
  reason: DrawerOpenChangeReason,
  event: Event | undefined,
) {
  if (!event) return false;
  const known = handlers.prevented.get(event);
  if (known !== undefined) return known;
  if (reason === 'escape-key') return runEscape(handlers, event as KeyboardEvent);
  if (reason === 'outside-press') {
    // UI SDK dismisses on the press's `pointerup` or `click`; the callbacks already ran on its
    // `pointerdown`, as in Radix, so they don't run twice for one press.
    if (event.type !== 'pointerdown' && handlers.lastPress !== undefined) return handlers.lastPress;
    return runPointerDownOutside(handlers, event as PointerEvent);
  }
  return false;
}

/**
 * Wraps an event so a handler's `preventDefault()` is recorded without touching the real
 * event, which UI SDK may have already prevented for its own reasons.
 */
function cancelableView<E extends Event>(event: E): [E, () => boolean] {
  let prevented = false;
  const view = new Proxy(event, {
    get(target, property) {
      if (property === 'preventDefault') {
        return () => {
          prevented = true;
        };
      }
      if (property === 'defaultPrevented') {
        return prevented;
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
  return [view, () => prevented];
}

function runEscape(handlers: DismissHandlers, event: KeyboardEvent) {
  let prevented = false;
  if (handlers.onEscapeKeyDown) {
    const [view, wasPrevented] = cancelableView(event);
    handlers.onEscapeKeyDown(view);
    prevented = wasPrevented();
  }
  handlers.prevented.set(event, prevented);
  return prevented;
}

function runPointerDownOutside(handlers: DismissHandlers, event: PointerEvent) {
  const outside = new CustomEvent('dismissableLayer.pointerDownOutside', {
    cancelable: true,
    detail: { originalEvent: event },
  });
  const prevented = dispatchOn(originalTarget(event), outside, (dispatched) => {
    handlers.onPointerDownOutside?.(dispatched);
    handlers.onInteractOutside?.(dispatched);
  });
  handlers.prevented.set(event, prevented);
  if (event.type === 'pointerdown') handlers.lastPress = prevented;
  return prevented;
}

function runFocusOutside(handlers: DismissHandlers, event: FocusEvent) {
  const outside = new CustomEvent('dismissableLayer.focusOutside', {
    cancelable: true,
    detail: { originalEvent: event },
  });
  const prevented = dispatchOn(originalTarget(event), outside, (dispatched) => {
    handlers.onFocusOutside?.(dispatched);
    handlers.onInteractOutside?.(dispatched);
  });
  handlers.prevented.set(event, prevented);
}

/** Open drawer contents, most recently opened last. Only the topmost one handles dismissals. */
const openContents: HTMLElement[] = [];

/** Whether an event's target is outside a drawer, counting popups lifted above it as inside. */
function isOutside(content: HTMLElement, event: Event) {
  const path = event.composedPath?.() ?? [event.target];
  if (!(path[0] instanceof Node)) return false;
  // The whole path, so presses inside a web component in the drawer count as inside.
  if (path.includes(content)) return false;
  return !closestInPath(event, '[data-vaul-elevated]');
}

/** Runs the callbacks as their events happen, while this drawer is open and on top. */
export function attachDismissCallbacks(content: HTMLElement, handlers: { current: DismissHandlers }) {
  openContents.push(content);
  const topmost = () => openContents[openContents.length - 1] === content;

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !topmost() || handlers.current.prevented.has(event)) return;
    if (closestInPath(event, '[data-vaul-elevated]')) return;
    runEscape(handlers.current, event);
  };
  const onPointerDown = (event: PointerEvent) => {
    if (!topmost()) return;
    handlers.current.lastPress = undefined;
    if (handlers.current.prevented.has(event) || !isOutside(content, event)) return;
    runPointerDownOutside(handlers.current, event);
  };
  const onFocusIn = (event: FocusEvent) => {
    if (!topmost() || !isOutside(content, event)) return;
    runFocusOutside(handlers.current, event);
  };

  const view = content.ownerDocument.defaultView ?? window;
  const { on, abort } = eventGroup(view);
  const capture = { capture: true, passive: false };
  on(view, 'keydown', onKeyDown, capture);
  on(view, 'pointerdown', onPointerDown, capture);
  on(view, 'focusin', onFocusIn, capture);
  return () => {
    const index = openContents.indexOf(content);
    if (index !== -1) openContents.splice(index, 1);
    abort();
  };
}
