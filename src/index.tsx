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
import { ScaledBackground } from './background';
import { NESTED_DISPLACEMENT } from './constants';
import { retainDragGate } from './drag-gate';
import { retainForeignLayers } from './foreign-layers';
import type { DrawerDirection, SnapPoint } from './types';
import {
  asChildProps,
  cancelableView,
  composeRefs,
  renderWith,
  stateAttribute,
  useIsomorphicLayoutEffect,
  useWindowWidth,
} from './utils';
import './style.css';

type OpenChangeDetails = Parameters<NonNullable<PrimitiveProps['onOpenChange']>>[1];
type SnapPointChangeDetails = Parameters<NonNullable<PrimitiveProps['onSnapPointChange']>>[1];

/** Radix-style dismissal callbacks a `Drawer.Content` can register with its root. */
type DismissHandlers = {
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  onPointerDownOutside?: (event: PointerDownOutsideEvent) => void;
  onInteractOutside?: (event: PointerDownOutsideEvent) => void;
};

export type PointerDownOutsideEvent = CustomEvent<{ originalEvent: PointerEvent | MouseEvent }>;

type DrawerContextValue = {
  direction: DrawerDirection;
  snapPoints: SnapPoint[] | undefined;
  handleOnly: boolean;
  autoFocus: boolean;
  dismissible: boolean;
  open: boolean;
  container: HTMLElement | null | undefined;
  dismissHandlers: React.RefObject<DismissHandlers>;
  setPortalContainer: (container: HTMLElement | null | undefined) => void;
  drag: React.RefObject<DragCallbacks>;
};

type DragCallbacks = {
  onDrag?: DialogProps['onDrag'];
  onRelease?: DialogProps['onRelease'];
  closingBySwipe: boolean;
};

const DrawerContext = React.createContext<DrawerContextValue | null>(null);

function useDrawerContext(part: string) {
  const context = React.useContext(DrawerContext);
  if (!context) {
    throw new Error(`Vaul: <Drawer.${part}> must be used inside <Drawer.Root>.`);
  }
  return context;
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
  /** Renders the drawer inside this element instead of the top layer, like a shadow root. */
  container?: HTMLElement | null;
  /**
   * When `true`, the first control inside the drawer is focused as it opens, even on touch
   * screens. By default a keyboard open focuses the first control and a touch open focuses the
   * drawer itself, so the on-screen keyboard doesn't jump up.
   * @default false
   */
  autoFocus?: boolean;
  /** Runs while the drawer is dragged, with how far it is from fully open: 0 open, 1 closed. */
  onDrag?: (event: PointerEvent | TouchEvent, percentageDragged: number) => void;
  /** Runs when a drag ends, with whether the drawer stays open. */
  onRelease?: (event: PointerEvent | TouchEvent, open: boolean) => void;
  /**
   * How the drawer moves. `"pointer"` follows touch, mouse and pen with a spring fitted to iOS
   * sheets. `"scroll-snap"` uses the browser's own scrolling for bottom drawers. `"auto"` picks
   * scroll snap for a bottom drawer on touch screens.
   * @default 'pointer'
   */
  driver?: DrawerDriver;
  /** Tunes the drawer's spring, fling and rubber band. Starts from `sheetPhysics.ios`. */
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
  /** @deprecated Vaul no longer restyles `body`. This has no effect. */
  noBodyStyles?: boolean;
  /** @deprecated Scroll locking is part of `modal`. This has no effect. */
  disablePreventScroll?: boolean;
  /** @deprecated Vaul no longer moves the page's scroll. This has no effect. */
  preventScrollRestoration?: boolean;
};

export type DrawerRootProps = DialogProps;

const RootContext = React.createContext(false);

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
    snapPoints,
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
    driver = 'pointer',
    physics,
    modalAbove,
    onSnapPointChange,
    // Deprecated v1 options, which UI SDK handles on its own.
    nested: _nested,
    closeThreshold: _closeThreshold,
    scrollLockTimeout: _scrollLockTimeout,
    fixed: _fixed,
    repositionInputs: _repositionInputs,
    noBodyStyles: _noBodyStyles,
    disablePreventScroll: _disablePreventScroll,
    preventScrollRestoration: _preventScrollRestoration,
    ...rest
  } = props;

  const isNested = React.useContext(RootContext);
  const [uncontrolledOpen, setUncontrolledOpen] = React.useState(defaultOpen);
  const open = openProp ?? uncontrolledOpen;
  // Whether the drawer is on screen, which stays true while it animates out.
  const [present, setPresent] = React.useState(open);
  const [portalContainer, setPortalContainer] = React.useState<HTMLElement | null | undefined>(undefined);
  const dismissHandlers = React.useRef<DismissHandlers>({});
  const drag = React.useRef<DragCallbacks>({ closingBySwipe: false });
  drag.current.onDrag = onDrag;
  drag.current.onRelease = onRelease;

  if (open && !present) {
    setPresent(true);
  }

  React.useEffect(() => (open ? retainForeignLayers() : undefined), [open]);

  const handleOpenChange = (next: boolean, details: OpenChangeDetails) => {
    if (!next && runDismissHandlers(dismissHandlers.current, details.reason, details.event)) {
      details.cancel();
      return;
    }

    onOpenChange?.(next, details);
    if (details.canceled) return;

    if (openProp === undefined) {
      setUncontrolledOpen(next);
    }
    // Read by `onRelease`, which reports after the drawer has decided, possibly after a very
    // short close has already finished. So it's only cleared when the drawer opens again.
    drag.current.closingBySwipe = !next && details.reason === 'swipe';
    if (!next) onClose?.();
  };

  const handleOpenChangeComplete = (next: boolean) => {
    onAnimationEnd?.(next);
    if (next) return;
    setPresent(false);
    // Like v1, a drawer with snap points opens at its first point again.
    if (snapPoints?.length && activeSnapPoint !== undefined && activeSnapPoint !== snapPoints[0]) {
      setActiveSnapPoint?.(snapPoints[0]!);
    }
  };

  const handleSnapPointChange = (snapPoint: SnapPoint, details: SnapPointChangeDetails) => {
    onSnapPointChange?.(snapPoint, details);
    if (!details.canceled) {
      setActiveSnapPoint?.(snapPoint);
    }
  };

  const resolvedModalAbove = modalAbove ?? undimmedSnapPoint(snapPoints, fadeFromIndex);
  const resolvedPhysics = snapToSequentialPoint ? { ...physics, skipSnapPoints: false } : physics;

  const context: DrawerContextValue = {
    direction,
    snapPoints,
    handleOnly,
    autoFocus,
    dismissible,
    open,
    container: container ?? portalContainer,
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
      side={direction}
      dismissible={dismissible}
      modal={modal}
      snapPoints={snapPoints as PrimitiveSnapPoint[] | undefined}
      snapPoint={activeSnapPoint as PrimitiveSnapPoint | null | undefined}
      onSnapPointChange={handleSnapPointChange}
      modalAbove={resolvedModalAbove as PrimitiveSnapPoint | undefined}
      // `handleOnly` and `data-vaul-no-drag` need the pointer driver, which honors no-drag areas.
      driver={handleOnly ? 'pointer' : driver}
      physics={resolvedPhysics}
      container={container ?? portalContainer}
    >
      <RootContext.Provider value>
        <DrawerContext.Provider value={context}>
          {shouldScaleBackground && !isNested ? (
            <ScaledBackground
              direction={direction}
              present={present}
              setBackgroundColorOnScale={setBackgroundColorOnScale}
            />
          ) : null}
          {children}
        </DrawerContext.Provider>
      </RootContext.Provider>
    </DrawerPrimitive>
  );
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

/** Runs Radix-style dismissal callbacks. Returns whether one of them prevented the dismissal. */
function runDismissHandlers(handlers: DismissHandlers, reason: DrawerOpenChangeReason, event: Event | undefined) {
  if (reason === 'escape-key' && handlers.onEscapeKeyDown && event) {
    const [view, prevented] = cancelableView(event as KeyboardEvent);
    handlers.onEscapeKeyDown(view);
    return prevented();
  }
  if (reason === 'outside-press' && (handlers.onPointerDownOutside || handlers.onInteractOutside)) {
    const outside = new CustomEvent('dismissableLayer.pointerDownOutside', {
      cancelable: true,
      detail: { originalEvent: event as PointerEvent },
    });
    handlers.onPointerDownOutside?.(outside);
    handlers.onInteractOutside?.(outside);
    return outside.defaultPrevented;
  }
  return false;
}

export function NestedRoot(props: DialogProps) {
  return <Root {...props} />;
}

type AsChild = { asChild?: boolean };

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
  /** Renders the drawer inside this element instead of the top layer. */
  container?: HTMLElement | null;
  /** @deprecated The drawer stays mounted while it animates out on its own. */
  forceMount?: true;
};

const PortalContext = React.createContext(false);

/**
 * Drawers render in the browser's top layer now, so a portal is no longer needed. `Portal` stays
 * for compatibility, and passes its `container` to the drawer.
 */
export function Portal({ children, container }: PortalProps) {
  const { setPortalContainer } = useDrawerContext('Portal');
  useIsomorphicLayoutEffect(() => {
    if (container === undefined) return;
    setPortalContainer(container);
    return () => setPortalContainer(undefined);
  }, [container, setPortalContainer]);
  return <PortalContext.Provider value>{children}</PortalContext.Provider>;
}

export type OverlayProps = Omit<React.ComponentPropsWithoutRef<'div'>, 'children'> &
  AsChild & { children?: React.ReactNode };

export const Overlay = React.forwardRef<HTMLDivElement, OverlayProps>(function Overlay(
  { asChild, children, ...props },
  ref,
) {
  const { snapPoints } = useDrawerContext('Overlay');
  const { element, children: content } = asChildProps(asChild, children);
  return (
    <DrawerBackdrop
      data-vaul-overlay=""
      data-vaul-snap-points={snapPoints && snapPoints.length > 0 ? 'true' : 'false'}
      {...props}
      ref={ref}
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
    /** Like Radix: runs on a press outside. `preventDefault()` keeps the drawer open. */
    onInteractOutside?: (event: PointerDownOutsideEvent) => void;
    /** @deprecated Use `keepMounted`. */
    forceMount?: true;
  };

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
    onInteractOutside,
    ...props
  },
  ref,
) {
  const { direction, snapPoints, handleOnly, autoFocus, container, dismissHandlers, drag } =
    useDrawerContext('Content');
  const contentRef = React.useRef<HTMLDivElement>(null);
  // The element comes and goes as the drawer opens and closes, so effects follow it in state.
  const [contentElement, setContentElement] = React.useState<HTMLDivElement | null>(null);
  const width = useWindowWidth();
  const { element, children: content } = asChildProps(asChild, children as React.ReactNode);

  dismissHandlers.current = { onEscapeKeyDown, onPointerDownOutside, onInteractOutside };

  React.useEffect(retainDragGate, []);
  useHandleOnly(contentElement, handleOnly);
  useDragCallbacks(contentElement, drag);

  const resolvedInitialFocus =
    initialFocus ??
    (onOpenAutoFocus
      ? () => {
          const event = new Event('vaul.openAutoFocus', { cancelable: true });
          onOpenAutoFocus(event);
          return event.defaultPrevented ? contentRef.current : firstFocusable(contentRef.current);
        }
      : autoFocus
      ? () => firstFocusable(contentRef.current)
      : undefined);

  const resolvedFinalFocus =
    finalFocus ??
    (onCloseAutoFocus
      ? () => {
          const event = new Event('vaul.closeAutoFocus', { cancelable: true });
          onCloseAutoFocus(event);
          return event.defaultPrevented ? null : triggerOf(contentRef.current);
        }
      : undefined);

  return (
    <DrawerContent
      data-vaul-drawer=""
      data-vaul-drawer-direction={direction}
      data-vaul-snap-points={snapPoints && snapPoints.length > 0 ? 'true' : 'false'}
      data-vaul-custom-container={container ? 'true' : 'false'}
      data-vaul-handle-only={handleOnly ? '' : undefined}
      {...props}
      ref={composeRefs(ref, contentRef, setContentElement)}
      style={(state: DrawerContentState) => ({
        // How much smaller a drawer gets per drawer stacked above it, as in v1.
        ...({ '--vaul-nested-scale-step': width ? NESTED_DISPLACEMENT / width : 0 } as React.CSSProperties),
        ...style,
      })}
      container={container}
      keepMounted={keepMounted ?? !!forceMount}
      initialFocus={resolvedInitialFocus}
      finalFocus={resolvedFinalFocus}
      render={renderWith('div', element, stateAttribute, slotOf(props))}
    >
      {content}
    </DrawerContent>
  );
});

const slotOf = (props: object) => (props as { 'data-slot'?: string })['data-slot'];

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"]), [contenteditable]:not([contenteditable="false"])';

function firstFocusable(container: HTMLElement | null) {
  return container?.querySelector<HTMLElement>(FOCUSABLE) ?? container;
}

function triggerOf(content: HTMLElement | null) {
  return content?.id ? document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(content.id)}"]`) : null;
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
 * v1's `onDrag` and `onRelease`. UI SDK writes `--drawer-progress` on the content every frame
 * of a drag, so the percentage dragged is read from it rather than computed again.
 */
function useDragCallbacks(content: HTMLElement | null, drag: React.RefObject<DragCallbacks>) {
  React.useEffect(() => {
    if (!content) return;
    let dragging = false;

    const onMove = (event: PointerEvent | TouchEvent) => {
      if (!content.hasAttribute('data-dragging')) return;
      dragging = true;
      const progress = parseFloat(content.style.getPropertyValue('--drawer-progress'));
      if (!Number.isNaN(progress)) {
        drag.current.onDrag?.(event, Math.min(1, Math.max(0, 1 - progress)));
      }
    };
    const onEnd = (event: PointerEvent | TouchEvent) => {
      if (!dragging) return;
      dragging = false;
      // On touch, `touchend` and `pointerup` arrive in either order, and the drawer decides
      // whether to close on its own release handler. Report once that decision is made.
      setTimeout(() => drag.current.onRelease?.(event, !drag.current.closingBySwipe));
    };

    const view = content.ownerDocument.defaultView ?? window;
    const moves = ['pointermove', 'touchmove'] as const;
    const ends = ['pointerup', 'touchend', 'pointercancel', 'touchcancel'] as const;
    moves.forEach((type) => view.addEventListener(type, onMove as EventListener, { passive: true }));
    ends.forEach((type) => view.addEventListener(type, onEnd as EventListener, { passive: true }));
    return () => {
      moves.forEach((type) => view.removeEventListener(type, onMove as EventListener));
      ends.forEach((type) => view.removeEventListener(type, onEnd as EventListener));
    };
  }, [content, drag]);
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
    value?: string;
    /** Runs before the drawer closes. A returned Promise keeps it open until it settles. */
    action?: (event: Event | undefined, details: { source: string }) => unknown;
    children?: React.ReactNode;
  };
export type TitleProps = React.ComponentPropsWithoutRef<'h2'> & AsChild;
export type DescriptionProps = React.ComponentPropsWithoutRef<'p'> & AsChild;

export const Close = withAsChild<CloseProps, HTMLButtonElement>(DrawerClose, 'button', 'Drawer.Close');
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
