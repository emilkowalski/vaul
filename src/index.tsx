'use client';

import * as React from 'react';
import {
  createDrawerController,
  Drawer as DrawerPrimitive,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerHandle,
  DrawerTitle,
  DrawerTrigger,
  sheetPhysics,
  type DrawerController,
  type DrawerDismissAttemptDetails,
  type DrawerDriver,
  type DrawerOpenChangeReason,
  type DrawerProps as PrimitiveProps,
  type DrawerSnapPointChangeReason,
  type SheetPhysics,
  type SnapPoint as PrimitiveSnapPoint,
  type DrawerBackdropState,
  type DrawerContentProps as PrimitiveContentOptions,
  type DrawerContentState,
  type DrawerTriggerProps as PrimitiveTriggerOptions,
} from '@ui-sdk/react/drawer';
import { createPortal, flushSync } from 'react-dom';
import { NestedBackground, ScaledBackground } from './background';
import { adoptDrawerStyles, frameToContainer, keepInsets, wantsContainerBox } from './container-frame';
import { NESTED_DISPLACEMENT } from './constants';
import { retainDragGate } from './drag-gate';
import { closestInPath, originalTarget } from './events';
import { retainForeignLayers } from './foreign-layers';
import { capHeight, followKeyboard, isIOS } from './keyboard';
import {
  alignRelease,
  captureInterruptedEntry,
  expectExit,
  mixOpacity,
  mixTranslate,
  retainSpringKeyframes,
} from './spring-keyframes';
import {
  catchInPlace,
  closeOutOfSight,
  endAtOpen,
  guardOutsideDrag,
  nativeDragProgress,
  stretchPastOpen,
} from './swipe-away';
import type { DrawerDirection, SnapPoint } from './types';
import {
  asChildProps,
  cancelableView,
  composeRefs,
  renderWith,
  stateAttribute,
  useIsomorphicLayoutEffect,
  useWindowDimension,
} from './utils';
import './style.css';

type OpenChangeDetails = Parameters<NonNullable<PrimitiveProps['onOpenChange']>>[1];
type SnapPointChangeDetails = Parameters<NonNullable<PrimitiveProps['onSnapPointChange']>>[1];

/**
 * Radix-style dismissal callbacks a `Drawer.Content` registers with its root. They run as the
 * event happens, before UI SDK applies `dismissible` or `modal`, like Radix. `prevented` records
 * which events a callback prevented, so the close UI SDK asks for next can be refused.
 */
type DismissHandlers = {
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  onPointerDownOutside?: (event: PointerDownOutsideEvent) => void;
  onFocusOutside?: (event: FocusOutsideEvent) => void;
  onInteractOutside?: (event: PointerDownOutsideEvent | FocusOutsideEvent) => void;
  prevented: WeakMap<Event, boolean>;
  /** What the callbacks decided for the last outside `pointerdown`, which a press's later events share. */
  lastPress?: boolean;
};

export type PointerDownOutsideEvent = CustomEvent<{ originalEvent: PointerEvent }>;
export type FocusOutsideEvent = CustomEvent<{ originalEvent: FocusEvent }>;

type DrawerContextValue = {
  sideways: boolean;
  direction: DrawerDirection;
  snapPoints: SnapPoint[] | undefined;
  handleOnly: boolean;
  autoFocus: boolean;
  dismissible: boolean;
  modal: boolean | 'trap-focus';
  open: boolean;
  container: Container | null | undefined;
  /** The overlay element, which follows a `container` with the drawer. */
  overlayRef: React.RefObject<HTMLElement | null>;
  overlayDimmed: boolean;
  dismissHandlers: React.RefObject<DismissHandlers>;
  setPortalContainer: (container: Container | null | undefined) => void;
  drag: React.RefObject<DragCallbacks>;
};

type DragCallbacks = {
  swipeExit?: 'default' | 'preserve';
  onDrag?: DialogProps['onDrag'];
  onRelease?: DialogProps['onRelease'];
  /** Whether the drawer is open as of the last render, read once a release has settled. */
  open: boolean;
};

const DrawerContext = React.createContext<DrawerContextValue | null>(null);

function useDrawerContext(part: string) {
  const context = React.useContext(DrawerContext);
  if (!context) {
    throw new Error(`Vaul: <Drawer.${part}> must be used inside <Drawer.Root>.`);
  }
  return context;
}

/** v1's props for snap points with a fade index. Kept for code that names these types. */
export interface WithFadeFromProps {
  snapPoints: SnapPoint[];
  fadeFromIndex: number;
}

/** v1's props for snap points without a fade index. Kept for code that names these types. */
export interface WithoutFadeFromProps {
  snapPoints?: SnapPoint[];
  fadeFromIndex?: never;
}

export type DialogProps = {
  children?: React.ReactNode;
  /** Whether the drawer is open. Pass it with `onOpenChange` to control the drawer. */
  open?: boolean;
  /**
   * Whether the drawer starts open. A drawer that is open when it mounts skips its entrance.
   * @default false
   */
  defaultOpen?: boolean;
  /**
   * Runs when the drawer wants to open or close. `details.reason` says why, like `"swipe"` or
   * `"escape-key"`, and `details.cancel()` keeps it as it is.
   */
  onOpenChange?: (open: boolean, details: OpenChangeDetails) => void;
  /** Runs when the drawer starts closing. */
  onClose?: () => void;
  /** Runs once the drawer has finished opening or closing, after its animation. */
  onAnimationEnd?: (open: boolean) => void;
  /**
   * The edge the drawer comes from.
   * @default 'bottom'
   */
  direction?: DrawerDirection;
  /**
   * When `false`, dragging, pressing outside and Escape leave the drawer open. `Drawer.Close`,
   * triggers and the `open` prop can still close it.
   * @default true
   */
  dismissible?: boolean;
  /**
   * `true` makes the rest of the page inert, locks its scroll and traps focus. `false` leaves the
   * page usable beside the drawer. `"trap-focus"` traps focus but leaves the page usable.
   * @default true
   */
  modal?: boolean | 'trap-focus';
  /**
   * Where the drawer can rest, from least to most visible. A fraction of the screen up to 1
   * (`0.5`), pixels (`"355px"` or `355`), `"20rem"`, `"50%"`, or `"content"` for its own size.
   */
  snapPoints?: SnapPoint[];
  /** The snap point the drawer rests on. Pass it with `setActiveSnapPoint` to control it. */
  activeSnapPoint?: SnapPoint | null;
  setActiveSnapPoint?: (snapPoint: SnapPoint | null) => void;
  /**
   * Index of the snap point from which the overlay dims the page. Below it, the page stays
   * undimmed and usable, like Maps.
   * @default the last snap point
   */
  fadeFromIndex?: number;
  /**
   * When `true`, a fast swipe moves one snap point at a time instead of skipping ahead.
   * @default false
   */
  snapToSequentialPoint?: boolean;
  /**
   * When `true`, only `Drawer.Handle` drags the drawer.
   * @default false
   */
  handleOnly?: boolean;
  /**
   * Scales the element with `data-vaul-drawer-wrapper` back while the drawer is open.
   * @default false
   */
  shouldScaleBackground?: boolean;
  /**
   * Whether the body turns black behind the scaled background.
   * @default true
   */
  setBackgroundColorOnScale?: boolean;
  /**
   * Keeps the drawer and its overlay inside this element's box, and renders them into it, like a
   * phone frame on a docs page or a shadow root.
   */
  container?: Container | null;
  /**
   * When `true`, the first control inside the drawer is focused as it opens, even on touch
   * screens. By default a keyboard open focuses the first control and a touch open focuses the
   * drawer itself, so the on-screen keyboard doesn't jump up.
   * @default false
   */
  autoFocus?: boolean;
  /** Runs while the drawer is dragged, with how far it is from fully open: 0 open, 1 closed. */
  onDrag?: (event: React.PointerEvent<HTMLDivElement>, percentageDragged: number) => void;
  /** Runs once a drag has been let go and the drawer has decided, with whether it stays open. */
  onRelease?: (event: React.PointerEvent<HTMLDivElement>, open: boolean) => void;
  /**
   * How the drawer moves. `"scroll-snap"` moves the drawer with the browser's own scrolling,
   * so a touch drag runs off the main thread. `"pointer"` follows touch, mouse and pen from
   * JavaScript. `"auto"` uses native scrolling on iOS for every edge and on other touch screens for bottom drawers.
   * With native scrolling, drag callbacks receive pointer events synthesized
   * from touch samples. Release is reported when the browser settles.
   * @default 'auto' for a plain modal drawer. 'pointer' with `snapPoints`, `container`,
   * `physics`, `onDrag`, `onRelease` or `handleOnly`, or when `dismissible` is `false` or `modal` isn't `true`.
   */
  driver?: DrawerDriver;
  /** Tunes the drawer's spring, fling and rubber band. Pass `sheetPhysics.ios` for the SDK defaults. */
  physics?: Partial<SheetPhysics>;
  /** At or below this snap point the page stays usable and undimmed. Overrides `fadeFromIndex`. */
  modalAbove?: SnapPoint;
  /** Runs when the drawer moves to another snap point, with why it moved. */
  onSnapPointChange?: (snapPoint: SnapPoint, details: SnapPointChangeDetails) => void;
  /** Runs when a dismissal was refused because `dismissible` is false. */
  onDismissAttempt?: (details: DrawerDismissAttemptDetails) => void;
  /** Opens, closes and moves the drawer from anywhere. Create one with `createDrawerController()`. */
  controller?: DrawerController<any, any>;
  /**
   * Whether pressing outside closes the drawer.
   * @default true, or false while the drawer isn't modal
   */
  closeOnOutsidePress?: boolean;
  /**
   * Whether `<meta name="theme-color">` dims with the overlay, so Safari's toolbars darken too.
   * @default false
   */
  themeColor?: boolean;
  /**
   * Keeps presses near the screen's edges from starting iOS Safari's back and forward swipe.
   * @default false
   */
  preventEdgeSwipe?: boolean;
  /** Elements that stay usable while the drawer makes the page inert, like a chat launcher. */
  persistentElements?: PrimitiveProps['persistentElements'];
  /**
   * Whether dragging toward a larger snap point on scrollable content moves the drawer first.
   * @default true
   */
  expandOnScroll?: boolean;
  /** Logs every state change with its reason, in development builds. */
  debug?: boolean;

  /** @deprecated Drawers nest on their own; a drawer opened inside another stacks on it. */
  nested?: boolean;
  /** @deprecated Releases now settle by velocity and position, like iOS. This has no effect. */
  closeThreshold?: number;
  /** @deprecated Scrolling hands off to dragging in the same gesture now. This has no effect. */
  scrollLockTimeout?: number;
  /** @deprecated The drawer follows the on-screen keyboard on its own. This has no effect. */
  fixed?: boolean;
  /** @deprecated The drawer follows the on-screen keyboard on its own. This has no effect. */
  repositionInputs?: boolean;
  /** Keeps `shouldScaleBackground` from turning `body` black. */
  noBodyStyles?: boolean;
  /** @deprecated Scroll locking is part of `modal`. This has no effect. */
  disablePreventScroll?: boolean;
  /** @deprecated Vaul no longer moves the page's scroll. This has no effect. */
  preventScrollRestoration?: boolean;
};

export type DrawerRootProps = DialogProps;

// null outside a drawer, zero for an unscaled stack, otherwise the number
// of levels already scaling the page.
const RootContext = React.createContext<number | null>(null);

export function Root(props: DialogProps) {
  const {
    children,
    open: openProp,
    defaultOpen = false,
    onOpenChange,
    onClose,
    onAnimationEnd,
    direction = 'bottom',
    dismissible = true,
    modal = true,
    snapPoints: providedPoints,
    activeSnapPoint,
    setActiveSnapPoint,
    fadeFromIndex,
    snapToSequentialPoint = false,
    handleOnly = false,
    shouldScaleBackground = false,
    setBackgroundColorOnScale = true,
    container,
    autoFocus = false,
    onDrag,
    onRelease,
    driver,
    physics,
    modalAbove,
    onSnapPointChange,
    // Deprecated v1 options, which UI SDK handles on its own.
    nested: _nested,
    closeThreshold: _closeThreshold,
    scrollLockTimeout: _scrollLockTimeout,
    fixed: _fixed,
    repositionInputs: _repositionInputs,
    noBodyStyles = false,
    disablePreventScroll: _disablePreventScroll,
    preventScrollRestoration: _preventScrollRestoration,
    ...rest
  } = props;

  const snapPoints = React.useMemo(() => {
    if (!providedPoints?.length) return providedPoints;
    const fractions = providedPoints.every((point) => typeof point === 'number' && point <= 1);
    const pixels = providedPoints.every((point) => typeof point === 'number' && point > 1);
    if (!fractions && !pixels) return providedPoints;
    return [...providedPoints].sort((a, b) => Number(a) - Number(b));
  }, [providedPoints]);
  const parentDepth = React.useContext(RootContext);
  const backgroundDepth = parentDepth === null ? Number(shouldScaleBackground) : parentDepth ? parentDepth + 1 : 0;
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const open = openProp ?? uncontrolledOpen;
  // Whether the drawer is on screen, which stays true while it animates out.
  const [present, setPresent] = React.useState(open);
  const [portalContainer, setPortalContainer] = React.useState<Container | null | undefined>(undefined);
  const dismissHandlers = React.useRef<DismissHandlers>({ prevented: new WeakMap() });
  const overlayRef = React.useRef<HTMLElement | null>(null);
  const drag = React.useRef<DragCallbacks>({ open });
  drag.current.onDrag = onDrag;
  drag.current.onRelease = onRelease;
  drag.current.open = open;
  // The snap point the drawer is at, as far as `setActiveSnapPoint` was told, for drawers that
  // listen without passing `activeSnapPoint`.
  const reportedSnapPoint = React.useRef<SnapPoint | null | undefined>(activeSnapPoint);
  const [restingSnapPoint, setRestingSnapPoint] = React.useState<SnapPoint | null | undefined>(undefined);

  if (open && !present) {
    setPresent(true);
  }

  React.useEffect(() => (open ? retainForeignLayers() : undefined), [open]);

  const handleOpenChange = (next: boolean, details: OpenChangeDetails) => {
    if (!next && dismissalPrevented(dismissHandlers.current, details.reason, details.event)) {
      details.cancel();
      return;
    }

    onOpenChange?.(next, details);
    if (details.canceled) return;

    drag.current.swipeExit = !next && details.reason === 'swipe' ? (physics ? 'preserve' : 'default') : undefined;
    // A controlled drawer can refuse the swipe. Once its first frame has
    // passed, a later close must not restart that abandoned release.
    if (drag.current.swipeExit && openProp !== undefined) {
      requestAnimationFrame(() => {
        drag.current.swipeExit = undefined;
      });
    }
    if (openProp === undefined) {
      setUncontrolledOpen(next);
    }
    if (!next) onClose?.();
  };

  const handleOpenChangeComplete = (next: boolean) => {
    onAnimationEnd?.(next);
    if (next) return;
    setPresent(false);
    setRestingSnapPoint(undefined);
    // Like v1, a drawer with snap points opens at its first point again, and says so.
    const current = activeSnapPoint !== undefined ? activeSnapPoint : reportedSnapPoint.current;
    if (snapPoints?.length && current != null && current !== snapPoints[0]) {
      reportedSnapPoint.current = snapPoints[0];
      setActiveSnapPoint?.(snapPoints[0]!);
    }
  };

  const handleSnapPointChange = (primitivePoint: SnapPoint, details: SnapPointChangeDetails) => {
    // Back to the value the app passed, like `'200'` for UI SDK's `'200px'`.
    const snapPoint = fromPrimitive(snapPoints, primitivePoint);
    const notify = () => {
      onSnapPointChange?.(snapPoint, details);
      if (details.canceled) return;
      reportedSnapPoint.current = snapPoint;
      setRestingSnapPoint(snapPoint);
      setActiveSnapPoint?.(snapPoint);
    };
    // UI SDK reads the controlled point again on release. If React hasn't
    // committed it yet the sheet springs back, then starts a third spring.
    if (details.reason === 'swipe' && activeSnapPoint !== undefined && details.event) flushSync(notify);
    else notify();
  };

  // Like Radix, the portal's own container wins over the root's, and its `null` means `<body>`.
  const resolvedContainer = portalContainer !== undefined ? portalContainer : container;
  const resolvedModalAbove = modalAbove ?? undimmedSnapPoint(snapPoints, fadeFromIndex);
  // Whether the overlay is dimming the page, for v1's `data-vaul-snap-points-overlay`.
  const currentSnapPoint = activeSnapPoint ?? restingSnapPoint ?? snapPoints?.[0];
  const overlayDimmed =
    !snapPoints?.length ||
    resolvedModalAbove === undefined ||
    snapPoints.indexOf(currentSnapPoint as SnapPoint) > snapPoints.indexOf(resolvedModalAbove);
  // From the highest stop, a v1-style 2px/ms flick over about a fifth
  // of the drawer should reach closed even on a tall screen. The SDK
  // projects velocity by rate / (1 - rate), normally just 99ms.
  const canFlickClosed =
    open &&
    dismissible &&
    !snapToSequentialPoint &&
    !physics &&
    snapPoints &&
    snapPoints.length > 1 &&
    currentSnapPoint === snapPoints[snapPoints.length - 1];
  const screenSize = useWindowDimension(
    canFlickClosed ? (direction === 'left' || direction === 'right' ? 'width' : 'height') : null,
  );
  const projection = screenSize && currentSnapPoint != null ? snapProjection(currentSnapPoint, screenSize) : 0;

  // Approximate v1's logarithmic pull with the SDK's pointer curve.
  // At 100px and 300px the two curves agree to within a pixel.
  const resolvedPhysics = React.useMemo(
    () => ({
      rubberBand: 0.55,
      rubberBandDimension: 36,
      ...(projection && { projectionRate: projection / (projection + 1) }),
      ...physics,
      ...(snapToSequentialPoint && { skipSnapPoints: false }),
    }),
    [physics, projection, snapToSequentialPoint],
  );

  // Preserve native pointer events for existing drag callbacks by default.
  // Explicit auto or scroll-snap opts into passive touch tracking instead.
  // The scroll driver only reports refused swipes through negative
  // scrollTop, which browsers can clamp to zero at the first stop.
  const needsPointer =
    !dismissible ||
    modal !== true ||
    !!snapPoints?.length ||
    !!resolvedContainer ||
    !!physics ||
    !!onDrag ||
    !!onRelease;
  const resolvedDriver = handleOnly ? 'pointer' : driver ?? (needsPointer ? 'pointer' : 'auto');

  // UI SDK's native viewport scrolls along local Y. Orient it at the
  // requested edge on touch screens, keeping the public direction physical.
  // Chromium projects fling velocity in screen coordinates even when the
  // scroller is reversed. An upward release can fling a top sheet back open.
  const nativeEdge =
    direction !== 'bottom' &&
    !snapPoints?.length &&
    !resolvedContainer &&
    typeof window !== 'undefined' &&
    (isIOS() || /iP(hone|ad|od)/.test(window.navigator.userAgent)) &&
    (resolvedDriver === 'scroll-snap' ||
      (resolvedDriver === 'auto' && window.matchMedia?.('(hover: none) and (pointer: coarse)').matches));
  const context: DrawerContextValue = {
    sideways: nativeEdge && direction !== 'top',
    direction,
    snapPoints,
    handleOnly,
    autoFocus,
    dismissible,
    modal,
    open,
    container: resolvedContainer,
    overlayRef,
    overlayDimmed,
    dismissHandlers,
    setPortalContainer,
    drag,
  };

  return (
    <DrawerPrimitive
      {...rest}
      open={open}
      onOpenChange={handleOpenChange}
      onOpenChangeComplete={handleOpenChangeComplete}
      side={nativeEdge ? 'bottom' : direction}
      dismissible={dismissible}
      modal={present && !open ? false : modal}
      snapPoints={snapPoints?.map(toPrimitive) as PrimitiveSnapPoint[] | undefined}
      snapPoint={
        (activeSnapPoint == null ? activeSnapPoint : toPrimitive(activeSnapPoint)) as
          | PrimitiveSnapPoint
          | null
          | undefined
      }
      onSnapPointChange={handleSnapPointChange}
      modalAbove={
        (resolvedModalAbove === undefined ? undefined : toPrimitive(resolvedModalAbove)) as
          | PrimitiveSnapPoint
          | undefined
      }
      // `handleOnly` and `data-vaul-no-drag` need the pointer driver, which honors no-drag areas.
      driver={nativeEdge ? 'scroll-snap' : resolvedDriver}
      physics={resolvedPhysics}
      container={resolvedContainer}
    >
      <RootContext.Provider value={backgroundDepth}>
        <DrawerContext.Provider value={context}>
          {backgroundDepth === 1 ? (
            <ScaledBackground
              direction={direction}
              present={present}
              setBackgroundColorOnScale={setBackgroundColorOnScale}
              noBodyStyles={noBodyStyles}
            />
          ) : backgroundDepth > 1 ? (
            <NestedBackground depth={backgroundDepth} present={present} />
          ) : null}
          {children}
        </DrawerContext.Provider>
      </RootContext.Provider>
    </DrawerPrimitive>
  );
}

function snapProjection(point: SnapPoint, screenSize: number) {
  // For content-sized stops the viewport is an upper bound.
  let size = screenSize;
  if (typeof point === 'number') size = point <= 1 ? point * screenSize : point;
  else if (point.endsWith('%')) size = (parseFloat(point) / 100) * screenSize;
  else if (point.endsWith('px') || Number.isFinite(Number(point))) size = parseFloat(point);
  return Math.max(99, 0.4 * Math.min(size, screenSize));
}

/** v1 read a unitless string like `'200'` as pixels; UI SDK needs the unit. */
function toPrimitive(point: SnapPoint): SnapPoint {
  return typeof point === 'string' && /^\d+(\.\d+)?$/.test(point.trim()) ? `${point.trim()}px` : point;
}

function fromPrimitive(snapPoints: SnapPoint[] | undefined, point: SnapPoint): SnapPoint {
  return snapPoints?.find((candidate) => toPrimitive(candidate) === point) ?? point;
}

/**
 * The snap point at or below which the page stays undimmed, from `fadeFromIndex`. v1 left the
 * overlay transparent below that index but still blocked the page; now the page stays usable.
 */
function undimmedSnapPoint(snapPoints: SnapPoint[] | undefined, fadeFromIndex: number | undefined) {
  if (!snapPoints || snapPoints.length < 2) return undefined;
  const index = fadeFromIndex ?? snapPoints.length - 1;
  return index > 0 ? snapPoints[Math.min(index, snapPoints.length) - 1] : undefined;
}

/**
 * Whether a Radix-style callback prevented this close. The callbacks normally ran already, as
 * the event happened (see `useDismissCallbacks`); if UI SDK got to the event first, they run now.
 */
function dismissalPrevented(handlers: DismissHandlers, reason: DrawerOpenChangeReason, event: Event | undefined) {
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

/**
 * Like Radix, dispatches the outside event on what was pressed or focused, so the callbacks see it
 * as `event.target`, and runs them from a listener for it.
 */
function dispatchOutside<E extends CustomEvent>(original: Event, outside: E, run: (event: E) => void) {
  const target = originalTarget(original);
  if (target instanceof EventTarget) {
    const listener = (event: Event) => run(event as E);
    target.addEventListener(outside.type, listener, { once: true });
    target.dispatchEvent(outside);
    target.removeEventListener(outside.type, listener);
  } else {
    run(outside);
  }
  return outside.defaultPrevented;
}

function runPointerDownOutside(handlers: DismissHandlers, event: PointerEvent) {
  const outside = new CustomEvent('dismissableLayer.pointerDownOutside', {
    cancelable: true,
    detail: { originalEvent: event },
  });
  const prevented = dispatchOutside(event, outside, (dispatched) => {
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
  const prevented = dispatchOutside(event, outside, (dispatched) => {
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

/**
 * Runs Radix's `onEscapeKeyDown`, `onPointerDownOutside`, `onFocusOutside` and
 * `onInteractOutside` as those events happen, for the topmost open drawer, like Radix. So they run
 * even when the drawer won't close, as with `dismissible={false}` or `modal={false}`.
 */
function useDismissCallbacks(content: HTMLElement | null, open: boolean, handlers: React.RefObject<DismissHandlers>) {
  React.useEffect(() => {
    if (!content || !open) return;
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
    view.addEventListener('keydown', onKeyDown, true);
    view.addEventListener('pointerdown', onPointerDown, true);
    view.addEventListener('focusin', onFocusIn, true);
    return () => {
      openContents.splice(openContents.indexOf(content), 1);
      view.removeEventListener('keydown', onKeyDown, true);
      view.removeEventListener('pointerdown', onPointerDown, true);
      view.removeEventListener('focusin', onFocusIn, true);
    };
  }, [content, open, handlers]);
}

export function NestedRoot(props: DialogProps) {
  return <Root {...props} />;
}

type AsChild = { asChild?: boolean };
/** Where a drawer renders: an element, or a shadow root. */
type Container = Element | DocumentFragment;

export type TriggerProps = Omit<React.ComponentPropsWithoutRef<'button'>, 'children'> &
  PrimitiveTriggerOptions &
  AsChild & { children?: React.ReactNode };

export const Trigger = React.forwardRef<HTMLButtonElement, TriggerProps>(function Trigger(
  { asChild, children, ...props },
  ref,
) {
  const { element, children: content } = asChildProps(asChild, children);
  return (
    <DrawerTrigger {...props} ref={ref} render={renderWith('button', element, stateAttribute, slotOf(props))}>
      {content}
    </DrawerTrigger>
  );
});

export type PortalProps = {
  children?: React.ReactNode;
  /** Keeps the drawer and its overlay inside this element. See `container` on `Drawer.Root`. */
  container?: Container | null;
  /** Keeps `Drawer.Content` mounted, hidden, while the drawer is closed. */
  forceMount?: true;
};

const PortalContext = React.createContext<{ forceMount: boolean }>({ forceMount: false });

/**
 * Like v1, renders the overlay and content at the end of `document.body`, so the drawer isn't
 * part of a surrounding `<form>`. The drawer still shows in the browser's top layer. With a
 * `container`, it renders into that element instead.
 */
export function Portal({ children, container, forceMount }: PortalProps) {
  const { setPortalContainer, container: rootContainer } = useDrawerContext('Portal');
  const [mounted, setMounted] = React.useState(false);

  useIsomorphicLayoutEffect(() => setMounted(true), []);
  useIsomorphicLayoutEffect(() => {
    if (container === undefined) return;
    setPortalContainer(container);
    return () => setPortalContainer(undefined);
  }, [container, setPortalContainer]);

  const content = <PortalContext.Provider value={{ forceMount: !!forceMount }}>{children}</PortalContext.Provider>;
  // With a container, UI SDK moves the drawer into it.
  // `null` means no container, as in Radix: the drawer goes to `<body>`, even with one on the root.
  if (container != null || (container === undefined && rootContainer)) return content;
  if (!mounted) return null;
  return createPortal(content, document.body);
}

export type OverlayProps = Omit<React.ComponentPropsWithoutRef<'div'>, 'children'> &
  AsChild & {
    children?: React.ReactNode;
    /** @deprecated Radix's prop. The overlay mounts and unmounts with the content. */
    forceMount?: true;
  };

/** Refs, so they're in place before UI SDK starts the opening animation. */
const springOverlay = (el: HTMLElement | null) => {
  if (el) return retainSpringKeyframes(el, 'opacity', mixOpacity);
};
const springContent = (el: HTMLElement | null) => {
  if (el) return retainSpringKeyframes(el, 'translate', mixTranslate(el));
};

export const Overlay = React.forwardRef<HTMLDivElement, OverlayProps>(function Overlay(
  { asChild, children, forceMount: _forceMount, ...props },
  ref,
) {
  const { snapPoints, modal, open, overlayRef, overlayDimmed } = useDrawerContext('Overlay');
  const composedRef = React.useMemo(() => composeRefs(ref, overlayRef, springOverlay), [ref, overlayRef]);
  const { element, children: content } = asChildProps(asChild, children);
  // Like v1, a drawer that leaves the page usable has no overlay to block it.
  if (modal === false) return null;
  const hasSnapPoints = !!snapPoints && snapPoints.length > 0;
  return (
    <DrawerBackdrop
      data-vaul-overlay=""
      data-vaul-snap-points={open && hasSnapPoints ? 'true' : 'false'}
      data-vaul-snap-points-overlay={open && overlayDimmed ? 'true' : 'false'}
      data-vaul-animate="true"
      {...props}
      ref={composedRef}
      render={renderWith('div', element, stateAttribute, slotOf(props))}
    >
      {content}
    </DrawerBackdrop>
  );
});

export type ContentProps = Omit<React.ComponentPropsWithoutRef<'div'>, 'children' | 'style'> &
  PrimitiveContentOptions & {
    // Plain nodes and styles, as in v1, so wrappers that render `{children}` (like shadcn/ui's)
    // keep type-checking.
    children?: React.ReactNode;
    style?: React.CSSProperties;
  } & AsChild & {
    /** Like Radix: runs as the drawer opens. `preventDefault()` keeps focus on the drawer itself. */
    onOpenAutoFocus?: (event: Event) => void;
    /** Like Radix: runs as the drawer closes. `preventDefault()` leaves focus where it is. */
    onCloseAutoFocus?: (event: Event) => void;
    /** Like Radix: runs on Escape. `preventDefault()` keeps the drawer open. */
    onEscapeKeyDown?: (event: KeyboardEvent) => void;
    /** Like Radix: runs on a press outside. `preventDefault()` keeps the drawer open. */
    onPointerDownOutside?: (event: PointerDownOutsideEvent) => void;
    /** Like Radix: runs when focus moves outside. */
    onFocusOutside?: (event: FocusOutsideEvent) => void;
    /** Like Radix: runs on a press or focus outside. `preventDefault()` keeps the drawer open. */
    onInteractOutside?: (event: PointerDownOutsideEvent | FocusOutsideEvent) => void;
    /** Keeps the content mounted, hidden, while the drawer is closed. Same as `keepMounted`. */
    forceMount?: true;
  };

/** The drawers this one is opened from inside, closest first. */
const ParentsContext = React.createContext<Array<React.RefObject<HTMLDivElement | null>>>([]);

export const Content = React.forwardRef<HTMLDivElement, ContentProps>(function Content(
  {
    asChild,
    children,
    style,
    forceMount,
    keepMounted,
    initialFocus,
    finalFocus,
    onOpenAutoFocus,
    onCloseAutoFocus,
    onEscapeKeyDown,
    onPointerDownOutside,
    onFocusOutside,
    onInteractOutside,
    ...props
  },
  ref,
) {
  const {
    direction,
    snapPoints,
    handleOnly,
    autoFocus,
    container,
    dismissHandlers,
    drag,
    open,
    overlayRef,
    modal,
    dismissible,
    sideways,
  } = useDrawerContext('Content');
  const portal = React.useContext(PortalContext);
  const contentRef = React.useRef<HTMLDivElement>(null);
  // The element comes and goes as the drawer opens and closes, so effects follow it in state.
  const [contentElement, setContentElement] = React.useState<HTMLDivElement | null>(null);
  // Stable, so a callback ref isn't detached and reattached on every render.
  const composedRef = React.useMemo(
    () => composeRefs<HTMLDivElement>(ref, contentRef, setContentElement, sideways ? undefined : springContent),
    [ref, sideways],
  );
  // A side drawer still lays out in screen coordinates. Give the SDK a
  // sheet whose local height is the drawer's physical width, including
  // when responsive styles change that width during rotation.
  const sheet = sideways ? contentElement?.closest<HTMLElement>('[data-vaul-axis]') : contentElement;
  useIsomorphicLayoutEffect(() => {
    if (!sideways || !contentElement || !sheet) return;
    const size = () => {
      const width = contentElement.offsetWidth;
      if (width) sheet.style.height = width + 'px';
    };
    size();
    const observer = new ResizeObserver(size);
    observer.observe(contentElement);
    return () => observer.disconnect();
  }, [sideways, contentElement, sheet]);
  const crossSize = useWindowDimension(direction === 'left' || direction === 'right' ? 'height' : 'width');
  const { element, children: content } = asChildProps(asChild, children as React.ReactNode);

  Object.assign(dismissHandlers.current, { onEscapeKeyDown, onPointerDownOutside, onFocusOutside, onInteractOutside });

  React.useEffect(retainDragGate, []);
  useHandleOnly(contentElement, handleOnly);
  useDismissCallbacks(contentElement, open, dismissHandlers);
  useDragCallbacks(contentElement, drag, !!drag.current.onDrag || !!drag.current.onRelease);

  // Inside a shadow root, the drawer needs Vaul's and UI SDK's styles copied in first.
  useIsomorphicLayoutEffect(() => {
    const root = contentElement?.getRootNode();
    if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) adoptDrawerStyles(root);
  }, [contentElement]);

  useIsomorphicLayoutEffect(() => {
    // Framed before insets are measured, so a percentage inset resolves against the container.
    // A shadow root's box is its host's.
    const box = typeof ShadowRoot !== 'undefined' && container instanceof ShadowRoot ? container.host : container;
    if (!(box instanceof HTMLElement) || !contentElement) return;
    const framesContent = wantsContainerBox(contentElement);
    return frameToContainer(box, () => {
      const overlay = overlayRef.current;
      return [
        framesContent
          ? contentElement.closest<HTMLElement>('[data-slot="drawer-viewport"]') ?? contentElement.parentElement
          : null,
        overlay && (overlay.hasAttribute('data-vaul-framed') || wantsContainerBox(overlay)) ? overlay : null,
      ];
    });
  }, [container, contentElement, overlayRef]);

  const parents = React.useContext(ParentsContext);
  // Stack animations and native scroll timelines belong to the SDK sheet.
  // On iOS the visible side panel is a descendant of that sheet.
  const axisRef = React.useRef<HTMLDivElement>(null);
  const axisSpringRef = React.useMemo(() => composeRefs<HTMLDivElement>(axisRef, springContent), []);
  const ancestry = React.useMemo(() => [sideways ? axisRef : contentRef, ...parents], [sideways, parents]);

  // Only the front drawer should drive the stack. Between its entrance spring
  // and its scroll timeline, an older timeline can otherwise win for one frame.
  useIsomorphicLayoutEffect(() => {
    if (!open || parents.length < 2) return;
    const restore: Array<() => void> = [];
    for (const { current } of parents.slice(1)) {
      if (!current) continue;
      for (const animation of current.getAnimations?.() ?? []) {
        const source = (animation.timeline as { source?: Element } | null)?.source;
        if (!source || !parents.some((parent) => parent.current?.parentElement === source)) continue;
        const effect = animation.effect as KeyframeEffect | null;
        if (effect?.target !== current || effect.getKeyframes()[0]?.['--drawer-stack'] === undefined) continue;
        // Detaching a live scroll timeline's target can crash WebKit when
        // another sheet starts animating the same ancestor.
        const frames = effect.getKeyframes();
        effect.setKeyframes([]);
        restore.push(() => effect.setKeyframes(frames));
      }
    }
    return () => restore.forEach((reset) => reset());
  }, [open, parents]);

  // Snap points and cancelled swipes don't run the close effect. Check
  // once when the SDK drops data-dragging, before the next paint.
  useIsomorphicLayoutEffect(() => {
    if (!contentElement || !open) return;
    const observer = new MutationObserver(() => {
      if (contentElement.dataset.driver !== 'pointer' || contentElement.hasAttribute('data-dragging')) return;
      alignRelease(contentElement, overlayRef.current, contentElement.getAnimations(), parents, 'settle');
    });
    observer.observe(contentElement, { attributes: true, attributeFilter: ['data-dragging'] });
    return () => observer.disconnect();
  }, [open, contentElement, overlayRef, parents]);

  // Runs before UI SDK hears of the close, which happens in the root's own layout effect.
  useIsomorphicLayoutEffect(() => {
    if (!sheet || open) return;
    holdExit(sheet, overlayRef.current, parents, drag.current.swipeExit);
    drag.current.swipeExit = undefined;
    // The drawers below step forward again. UI SDK does this itself, except when native scrolling
    // swiped the drawer away: its scroll drives them there, and once it's gone they'd jump back.
    parents.forEach(({ current }, depth) => current?.style.setProperty('--drawer-stack', String(depth)));
  }, [sheet, open, parents, drag, overlayRef]);

  // In a layout effect, so it's cleaned up as the exit starts.
  useIsomorphicLayoutEffect(() => {
    if (contentElement && open) return followKeyboard(contentElement, direction, modal === true);
  }, [contentElement, open, direction, modal]);

  useIsomorphicLayoutEffect(() => {
    if (contentElement) return capHeight(contentElement, direction);
  }, [contentElement, direction]);

  useIsomorphicLayoutEffect(() => {
    if (contentElement && open && contentElement.dataset.driver === 'scroll-snap') {
      const stops = [
        guardOutsideDrag(contentElement),
        endAtOpen(contentElement),
        // Explicitly non-dismissible drawers keep the browser's elastic overscroll; see style.css.
        dismissible ? stretchPastOpen(contentElement) : null,
        catchInPlace(contentElement),
        dismissible ? closeOutOfSight(contentElement) : null,
      ];
      return () => stops.forEach((stop) => stop?.());
    }
  }, [contentElement, open, direction, dismissible, drag]);

  // Its viewport stays until the exit is over. A swipe that starts on it would scroll the drawer
  // below out of sight without that drawer hearing of a finger, and so without closing it.
  useIsomorphicLayoutEffect(() => {
    if (!contentElement || open || contentElement.dataset.driver !== 'scroll-snap') return;
    const host = contentElement.closest<HTMLElement>('[data-slot="drawer-viewport"]');
    if (!host) return;
    host.style.pointerEvents = 'none';
    return () => {
      host.style.pointerEvents = 'auto';
    };
  }, [contentElement, open]);

  const inlineStyle = React.useRef(style);
  inlineStyle.current = style;

  const staysMounted = keepMounted ?? (!!forceMount || portal.forceMount);
  // Only a retained drawer needs measuring again when reopened. Recreating the
  // measurement clone at release forces layout on the first frame of the exit.
  const retainedOpen = staysMounted && open;
  // A floating drawer keeps its offsets from the screen's edges, as in v1.
  useIsomorphicLayoutEffect(() => {
    if (!contentElement) return;
    let restore = keepInsets(contentElement, direction, inlineStyle.current);
    if (!restore) return;
    // Measured again on resize, for responsive offsets like `md:right-8`.
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      if (contentElement.parentElement?.hasAttribute('data-vaul-keyboard-frame')) return;
      frame = requestAnimationFrame(() => {
        restore?.();
        restore = keepInsets(contentElement, direction, inlineStyle.current);
      });
    };
    window.addEventListener('resize', onResize);
    // And when a container resizes, for percentages of it.
    const box = typeof ShadowRoot !== 'undefined' && container instanceof ShadowRoot ? container.host : container;
    const observer =
      box instanceof HTMLElement && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    if (box instanceof HTMLElement) observer?.observe(box);
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
      cancelAnimationFrame(frame);
      restore?.();
    };
  }, [contentElement, direction, retainedOpen, container]);

  const resolvedInitialFocus =
    initialFocus ??
    (onOpenAutoFocus
      ? () => {
          const event = dispatchOn(contentRef.current, 'vaul.openAutoFocus', onOpenAutoFocus);
          // Passing any function makes UI SDK treat focus as chosen, so the default is spelled out:
          // the drawer itself, unless `autoFocus` asks for its first field. That keeps a touch open
          // from popping up the keyboard, as v1 did.
          if (event.defaultPrevented) {
            // The handler may have focused something itself; keep that. A page element only when the
            // page stays usable, since a modal drawer's page is about to go inert.
            const active = deepActiveElement();
            const kept =
              active instanceof HTMLElement &&
              active !== document.body &&
              (containsDeep(contentRef.current, active) || modal !== true);
            return kept ? keepSelection(active) : contentRef.current;
          }
          return autoFocus ? firstFocusable(contentRef.current) : contentRef.current;
        }
      : autoFocus
      ? () => firstFocusable(contentRef.current)
      : // v1 left focus where it was. A modal drawer makes the page inert, so the closest is the
        // drawer itself, not its first field. A non-modal one too: UI SDK only closes it on Escape
        // while focus is inside.
        () => {
          // A field React's own `autoFocus` already focused keeps it.
          const active = deepActiveElement();
          const keep = active instanceof HTMLElement && containsDeep(contentRef.current, active);
          return keep ? keepSelection(active) : contentRef.current;
        });

  // Radix's `onCloseAutoFocus` runs once the drawer has closed and the page is usable again, so
  // the handler can focus something on the page; `preventDefault()` leaves focus where it is. UI
  // SDK's own focus return is turned off for it, and Vaul returns focus to the trigger itself.
  const closeAutoFocus = React.useRef(onCloseAutoFocus);
  closeAutoFocus.current = onCloseAutoFocus;
  // Starts closed, so a drawer that mounts open records what had focus too.
  const wasOpen = React.useRef(false);
  // What had focus before opening, for drawers opened without a `Drawer.Trigger`.
  const focusedBefore = React.useRef<HTMLElement | null>(null);
  // The last content element, for a handler run after it was removed.
  const lastContent = React.useRef<HTMLElement | null>(null);
  if (contentElement) lastContent.current = contentElement;
  useIsomorphicLayoutEffect(() => {
    const closing = wasOpen.current && !open;
    if (open && !wasOpen.current) {
      const active = deepActiveElement();
      focusedBefore.current =
        active instanceof HTMLElement && active !== document.body && !containsDeep(contentRef.current, active)
          ? active
          : null;
    }
    wasOpen.current = open;
    const content = contentRef.current;
    if (!closing || !closeAutoFocus.current || finalFocus !== undefined || !content) return;
    const hadFocus = focusIsWithin(content);
    const timer = setTimeout(() => {
      const event = dispatchOn(content, 'vaul.closeAutoFocus', closeAutoFocus.current);
      if (!event.defaultPrevented && hadFocus && focusIsWithin(content)) returnFocus(content, focusedBefore.current);
    });
    return () => clearTimeout(timer);
  }, [open]);
  // Unmounted while open, like a drawer removed by a route change: Radix still ran the handler.
  const finalFocusRef = React.useRef(finalFocus);
  finalFocusRef.current = finalFocus;
  const mounted = React.useRef(false);
  React.useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      // Strict Mode replays effects right away; only a real unmount leaves it unmounted.
      queueMicrotask(() => {
        if (mounted.current || !wasOpen.current) return;
        if (!closeAutoFocus.current || finalFocusRef.current !== undefined) return;
        const content = lastContent.current;
        const event = dispatchOn(content, 'vaul.closeAutoFocus', closeAutoFocus.current);
        if (!event.defaultPrevented && content && focusIsWithin(content)) returnFocus(content, focusedBefore.current);
      });
    };
  }, []);
  const keepNextDialog = React.useCallback(() => {
    const active = deepActiveElement();
    if (!(active instanceof HTMLElement) || containsDeep(lastContent.current, active)) return null;
    return active.closest('dialog, [role="dialog"], [role="alertdialog"]') ? active : null;
  }, []);
  const resolvedFinalFocus = finalFocus ?? (onCloseAutoFocus ? 'none' : keepNextDialog);

  const render = renderWith('div', element, stateAttribute, slotOf(props));
  return (
    <DrawerContent
      data-vaul-drawer=""
      data-vaul-drawer-direction={direction}
      data-vaul-snap-points={snapPoints && snapPoints.length > 0 ? 'true' : 'false'}
      data-vaul-custom-container={container ? 'true' : 'false'}
      data-vaul-non-dismissible={dismissible ? undefined : ''}
      data-vaul-handle-only={handleOnly ? '' : undefined}
      data-vaul-delayed-snap-points="false"
      data-vaul-animate="true"
      {...props}
      ref={sideways ? axisSpringRef : composedRef}
      style={(state: DrawerContentState) => ({
        // How much smaller a drawer gets per drawer stacked above it, as in v1.
        ...({ '--vaul-nested-scale-step': crossSize ? NESTED_DISPLACEMENT / crossSize : 0 } as React.CSSProperties),
        ...style,
      })}
      container={container}
      keepMounted={staysMounted}
      initialFocus={resolvedInitialFocus}
      finalFocus={resolvedFinalFocus}
      render={
        sideways
          ? (part, state) => (
              <div ref={part.ref} data-vaul-axis={direction}>
                <div data-vaul-upright="">
                  {render({ ...part, ref: composedRef, 'data-driver': 'scroll-snap' }, state)}
                </div>
              </div>
            )
          : render
      }
    >
      <ParentsContext.Provider value={ancestry}>{content}</ParentsContext.Provider>
    </DrawerContent>
  );
});

function holdExit(
  content: HTMLElement,
  overlay: HTMLElement | null,
  parents: React.ContextType<typeof ParentsContext>,
  swipe?: DragCallbacks['swipeExit'],
) {
  const animations = content.getAnimations?.() ?? [];
  if (swipe && alignRelease(content, overlay, animations, parents, swipe)) return;
  if (!swipe) expectExit(content);
  captureInterruptedEntry(content, animations);
  // Native exits may already be running when UI SDK starts waiting for animations.
  const left = animations.map(({ effect, playState }) => {
    const timing = effect?.getComputedTiming();
    const end = Number(timing?.endTime);
    return playState === 'running' && Number.isFinite(end) ? end - Number(timing?.localTime ?? 0) : 0;
  });
  const duration = Math.max(0, ...left);
  if (duration > 0) content.animate(null, { duration });
}

const slotOf = (props: object) => (props as { 'data-slot'?: string })['data-slot'];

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

/** The focused element, looking inside shadow roots. */
function deepActiveElement() {
  let active = document.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/** Whether `node` is inside `root`, counting what's inside the shadow roots of its elements. */
function containsDeep(root: Node | null, node: Node | null) {
  for (let current = node; root && current; ) {
    if (root.contains(current)) return true;
    const owner = current.getRootNode();
    current = owner instanceof ShadowRoot ? owner.host : null;
  }
  return false;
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

/** With `handleOnly`, only presses that start on the handle can drag. See `drag-gate.ts`. */
function useHandleOnly(content: HTMLElement | null, handleOnly: boolean) {
  useIsomorphicLayoutEffect(() => {
    if (!content || !handleOnly) return;
    content.setAttribute('data-drawer-no-drag', '');
    return () => content.removeAttribute('data-drawer-no-drag');
  }, [content, handleOnly]);
}

/**
 * v1 passed React pointer events from the content to `onDrag` and `onRelease`. These are native
 * events, read through a view that answers `currentTarget` with the content and `nativeEvent` with
 * the event itself, so handlers written for v1 keep working.
 */
function asContentEvent(event: PointerEvent, content: HTMLElement) {
  return new Proxy(event, {
    get(target, property) {
      if (property === 'currentTarget') return content;
      if (property === 'nativeEvent') return target;
      if (property === 'persist' || property === 'isDefaultPrevented' || property === 'isPropagationStopped') {
        return property === 'persist'
          ? () => {}
          : () => (property === 'isDefaultPrevented' ? target.defaultPrevented : false);
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as unknown as React.PointerEvent<HTMLDivElement>;
}

/**
 * v1's `onDrag` and `onRelease`. UI SDK writes `--drawer-progress` on the content every frame of
 * a drag, so the percentage dragged is read from it rather than computed again. The listeners sit
 * on the window because UI SDK prevents the release event, which keeps it from React handlers.
 */
function useDragCallbacks(content: HTMLElement | null, drag: React.RefObject<DragCallbacks>, enabled: boolean) {
  React.useEffect(() => {
    if (!content || !enabled) return;
    if (content.dataset.driver === 'scroll-snap') return trackNativeDrag(content, drag);
    let dragging = false;
    let pending: PointerEvent | null = null;
    const painted = new MutationObserver(() => {
      if (!pending) return;
      const event = pending;
      pending = null;
      const progress = parseFloat(content.style.getPropertyValue('--drawer-progress'));
      if (Number.isFinite(progress)) {
        drag.current.onDrag?.(asContentEvent(event, content), Math.min(1, Math.max(0, 1 - progress)));
      }
    });
    const onMove = (event: PointerEvent) => {
      if (!drag.current.onDrag && !drag.current.onRelease) return;
      if (!content.hasAttribute('data-dragging')) return;
      if (drag.current.onDrag) {
        if (!dragging) painted.observe(content, { attributes: true, attributeFilter: ['style'] });
        pending = event;
      }
      dragging = true;
    };
    const onEnd = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      painted.disconnect();
      pending = null;
      // The drawer decides whether to close in its own release handler, which on touch can run
      // after this one, and the owner of a controlled drawer may refuse. Report what happened once
      // that's settled: a frame later, the open state has re-rendered.
      view.requestAnimationFrame(() =>
        view.setTimeout(() => drag.current.onRelease?.(asContentEvent(event, content), drag.current.open)),
      );
    };

    const view = content.ownerDocument.defaultView ?? window;
    view.addEventListener('pointermove', onMove, { passive: true });
    view.addEventListener('pointerup', onEnd, { passive: true });
    view.addEventListener('pointercancel', onEnd, { passive: true });
    return () => {
      painted.disconnect();
      view.removeEventListener('pointermove', onMove);
      view.removeEventListener('pointerup', onEnd);
      view.removeEventListener('pointercancel', onEnd);
    };
  }, [content, drag, enabled]);
}

/**
 * When native scrolling takes over it cancels the pointer stream. Observe
 * the sheet's own scroll position passively, never the scrolling form inside.
 * The browser chooses the final snap after touchend, so report the release
 * once that decision is visible, including a controlled refusal.
 */
function trackNativeDrag(content: HTMLElement, drag: React.RefObject<DragCallbacks>) {
  const host = content.closest<HTMLElement>('[data-slot="drawer-viewport"]');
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

export type HandleProps = React.ComponentPropsWithoutRef<'div'> & {
  /** When `true`, pressing the handle doesn't move the drawer to its next snap point. */
  preventCycle?: boolean;
};

/**
 * The grabber. With more than one snap point it's a button: a press moves to the next snap point
 * and arrow keys, Home and End step between them. Otherwise it's a decorative bar.
 */
export const Handle = React.forwardRef<HTMLDivElement, HandleProps>(function Handle(
  { preventCycle = false, children, onClick, ...props },
  ref,
) {
  const { snapPoints, open } = useDrawerContext('Handle');
  const hitArea = (
    <span data-vaul-handle-hitarea="" aria-hidden="true">
      {children}
    </span>
  );

  if (!snapPoints || snapPoints.length < 2) {
    return (
      <div
        ref={ref}
        data-vaul-handle=""
        data-vaul-drawer-visible={open ? 'true' : 'false'}
        aria-hidden="true"
        onClick={onClick}
        {...props}
      >
        {hitArea}
      </div>
    );
  }

  return (
    <DrawerHandle
      aria-label="Resize drawer"
      data-vaul-handle=""
      data-vaul-drawer-visible={open ? 'true' : 'false'}
      {...(props as React.ComponentPropsWithoutRef<typeof DrawerHandle>)}
      ref={ref as React.Ref<HTMLButtonElement>}
      render={slotOf(props) !== undefined ? renderWith('button', undefined, undefined, slotOf(props)) : undefined}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
        onClick?.(event as unknown as React.MouseEvent<HTMLDivElement>);
        if (preventCycle) event.preventDefault();
      }}
    >
      {hitArea}
    </DrawerHandle>
  );
});

type PartComponent = React.ComponentType<any>;

/** Wraps a UI SDK part so it also takes Radix's `asChild`. */
function withAsChild<Props extends object, Element extends HTMLElement>(
  Part: PartComponent,
  tag: string,
  displayName: string,
) {
  const Component = React.forwardRef<Element, Props & AsChild & { children?: React.ReactNode }>(function Part_(
    props,
    ref,
  ) {
    const { asChild, children, ...rest } = props;
    const { element, children: content } = asChildProps(asChild, children);
    return (
      <Part
        {...rest}
        ref={ref}
        render={element || slotOf(rest) !== undefined ? renderWith(tag, element, undefined, slotOf(rest)) : undefined}
      >
        {content}
      </Part>
    );
  });
  Component.displayName = displayName;
  return Component;
}

export type CloseProps = Omit<React.ComponentPropsWithoutRef<'button'>, 'value' | 'children'> &
  AsChild & {
    /** Reported as `details.returnValue` in `onOpenChange`, and by a controller's `open()`. */
    value?: string | number;
    /** Runs before the drawer closes. A returned Promise keeps it open until it settles. */
    action?: (event: Event | undefined, details: { source: string }) => unknown;
    children?: React.ReactNode;
  };
export type TitleProps = React.ComponentPropsWithoutRef<'h2'> & AsChild;
export type DescriptionProps = React.ComponentPropsWithoutRef<'p'> & AsChild;

const CloseBase = withAsChild<CloseProps, HTMLButtonElement>(DrawerClose, 'button', 'Drawer.Close');

export const Close = React.forwardRef<HTMLButtonElement, CloseProps>(function Close({ value, ...props }, ref) {
  return <CloseBase {...props} value={value === undefined ? undefined : String(value)} ref={ref} />;
});
Close.displayName = 'Drawer.Close';
export const Title = withAsChild<TitleProps, HTMLHeadingElement>(DrawerTitle, 'h2', 'Drawer.Title');
export const Description = withAsChild<DescriptionProps, HTMLParagraphElement>(
  DrawerDescription,
  'p',
  'Drawer.Description',
);

Trigger.displayName = 'Drawer.Trigger';
Overlay.displayName = 'Drawer.Overlay';
Content.displayName = 'Drawer.Content';
Handle.displayName = 'Drawer.Handle';

export const Drawer: {
  Root: typeof Root;
  NestedRoot: typeof NestedRoot;
  Content: typeof Content;
  Overlay: typeof Overlay;
  Trigger: typeof Trigger;
  Portal: typeof Portal;
  Handle: typeof Handle;
  Close: typeof Close;
  Title: typeof Title;
  Description: typeof Description;
} = {
  Root,
  NestedRoot,
  Content,
  Overlay,
  Trigger,
  Portal,
  Handle,
  Close,
  Title,
  Description,
};

export { createDrawerController, sheetPhysics };
export type {
  DrawerController,
  DrawerDismissAttemptDetails,
  DrawerDriver,
  DrawerOpenChangeReason,
  DrawerSnapPointChangeReason,
  SheetPhysics,
};
export type { DrawerDirection, SnapPoint };
