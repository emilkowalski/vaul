import type * as React from 'react';
import type {
  DrawerController,
  DrawerDismissAttemptDetails,
  DrawerDriver,
  DrawerProps as PrimitiveProps,
  SheetPhysics,
} from '@ui-sdk/react/drawer';

export type DrawerDirection = 'top' | 'bottom' | 'left' | 'right';

/**
 * Where a drawer can rest, measured from the edge it comes from.
 * A fraction of the screen up to 1 (`0.5`), pixels (`320` or `"320px"`), `"20rem"`, `"50%"`, or `"content"`.
 */
export type SnapPoint = number | string;

/** Where a drawer renders: an element, or a shadow root. */
export type Container = Element | DocumentFragment;

export type OpenChangeDetails = Parameters<NonNullable<PrimitiveProps['onOpenChange']>>[1];
export type SnapPointChangeDetails = Parameters<NonNullable<PrimitiveProps['onSnapPointChange']>>[1];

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

export type PointerDownOutsideEvent = CustomEvent<{ originalEvent: PointerEvent }>;
export type FocusOutsideEvent = CustomEvent<{ originalEvent: FocusEvent }>;
