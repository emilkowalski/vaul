import * as React from 'react';
import { Drawer as DrawerPrimitive, type SnapPoint as PrimitiveSnapPoint } from '@ui-sdk/react/drawer';
import { flushSync } from 'react-dom';
import { NestedBackground, ScaledBackground } from './background';
import { BackgroundDepthContext, DrawerContext, type DrawerContextValue } from './context';
import { dismissalPrevented, type DismissHandlers } from './dismiss';
import { isIOS } from './dom';
import type { DragCallbacks } from './drag-callbacks';
import { foreignLayers, nativeScroll } from './lazy';
import { flickProjection, fromPrimitive, sortSnapPoints, toPrimitive, undimmedSnapPoint } from './snap-points';
import type { Container, DialogProps, OpenChangeDetails, SnapPoint, SnapPointChangeDetails } from './types';
import { useWindowDimension } from './utils';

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

  const snapPoints = React.useMemo(() => sortSnapPoints(providedPoints), [providedPoints]);
  const parentDepth = React.useContext(BackgroundDepthContext);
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

  React.useEffect(() => (open ? foreignLayers.use((layers) => layers.retainForeignLayers()) : undefined), [open]);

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
  // From the highest stop, a flick should be able to close the drawer, as in v1.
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
  const projection = screenSize && currentSnapPoint != null ? flickProjection(currentSnapPoint, screenSize) : 0;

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
  // Native momentum can carry past a stop, so sequential snapping stays on the pointer.
  const needsPointer =
    !dismissible ||
    modal !== true ||
    snapToSequentialPoint ||
    !!resolvedContainer ||
    !!physics ||
    !!onDrag ||
    !!onRelease;
  const resolvedDriver = handleOnly ? 'pointer' : driver ?? (needsPointer ? 'pointer' : 'auto');

  // Whether UI SDK moves the drawer by native scrolling, as it does on touch screens.
  const scrollSnap =
    resolvedDriver === 'scroll-snap' ||
    (resolvedDriver === 'auto' &&
      typeof window !== 'undefined' &&
      !!window.matchMedia?.('(hover: none) and (pointer: coarse)').matches);
  // UI SDK's native viewport scrolls along local Y. Orient it at the
  // requested edge on touch screens, keeping the public direction physical.
  // Chromium projects fling velocity in screen coordinates even when the
  // scroller is reversed. An upward release can fling a top sheet back open.
  const nativeEdge =
    scrollSnap &&
    direction !== 'bottom' &&
    !snapPoints?.length &&
    !resolvedContainer &&
    typeof window !== 'undefined' &&
    (isIOS() || /iP(hone|ad|od)/.test(window.navigator.userAgent));
  // UI SDK keeps snap points on the pointer driver when the page is usable below a stop
  // (`modalAbove`), since its scroller covers the page. Vaul lets taps through to the page
  // around the drawer there (style.css), so bottom snap points get native scrolling too: on
  // iOS, JavaScript-driven drags are held to 60 Hz while scrolling runs at the screen's rate.
  const nativeSnaps =
    scrollSnap && !!snapPoints?.length && direction === 'bottom' && rest.expandOnScroll !== false;
  // So they're there by the time a drawer opens.
  React.useEffect(() => {
    foreignLayers.preload();
    if (scrollSnap || nativeEdge) nativeScroll.preload();
  }, [scrollSnap, nativeEdge]);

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
      driver={nativeEdge || nativeSnaps ? 'scroll-snap' : resolvedDriver}
      physics={resolvedPhysics}
      container={resolvedContainer}
    >
      <BackgroundDepthContext.Provider value={backgroundDepth}>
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
      </BackgroundDepthContext.Provider>
    </DrawerPrimitive>
  );
}

export function NestedRoot(props: DialogProps) {
  return <Root {...props} />;
}
