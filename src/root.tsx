import * as React from 'react';
import {
  createDrawerController,
  Drawer as DrawerPrimitive,
  type SnapPoint as PrimitiveSnapPoint,
} from '@ui-sdk/react/drawer';
import { flushSync } from 'react-dom';
import { NestedBackground, ScaledBackground } from './background';
import { BackgroundDepthContext, DrawerContext, type DrawerContextValue } from './context';
import { dismissalPrevented, type DismissHandlers } from './dismiss';
import { drawerPhysics, projectionAxis, resolveDrawer, stepOnly } from './drawer-options';
import { isIOS } from './dom';
import type { DragCallbacks } from './drag-callbacks';
import { foreignLayers, keyboard, nativeScroll } from './lazy';
import { fromPrimitive, sortSnapPoints, toPrimitive } from './snap-points';
import type { Container, DialogProps, OpenChangeDetails, SnapPoint, SnapPointChangeDetails } from './types';
import { useIsomorphicLayoutEffect, useWindowDimension } from './utils';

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
  // The shared drag listener presents native events through Vaul's
  // React-compatible currentTarget/nativeEvent view (see asContentEvent).
  drag.current.onDrag = onDrag as unknown as DragCallbacks['onDrag'];
  drag.current.onRelease = onRelease as unknown as DragCallbacks['onRelease'];
  drag.current.open = open;
  // The snap point the drawer is at, as far as `setActiveSnapPoint` was told, for drawers that
  // listen without passing `activeSnapPoint`.
  const reportedSnapPoint = React.useRef<SnapPoint | null | undefined>(activeSnapPoint);
  const [restingSnapPoint, setRestingSnapPoint] = React.useState<SnapPoint | null | undefined>(undefined);

  if (open && !present) {
    setPresent(true);
  }

  React.useEffect(() => (open ? foreignLayers.use((layers) => layers.retainForeignLayers()) : undefined), [open]);

  // A controlled owner can ignore a close request or close without making one.
  const wasOpen = React.useRef(open);
  const commitOpen = () => {
    const closing = wasOpen.current && !open;
    wasOpen.current = open;
    if (closing) onClose?.();
  };
  useIsomorphicLayoutEffect(commitOpen, [open]);

  const multiple = !!snapPoints && snapPoints.length > 1;
  const controller = React.useMemo(
    () => rest.controller ?? (multiple ? createDrawerController() : undefined),
    [rest.controller, multiple],
  );
  const currentSnapPoint = activeSnapPoint ?? restingSnapPoint ?? snapPoints?.[0];

  const handleOpenChange = (next: boolean, details: OpenChangeDetails) => {
    if (!next && snapToSequentialPoint && stepOnly(null, details, snapPoints, currentSnapPoint, controller)) return;
    if (!next && dismissalPrevented(dismissHandlers.current, details.reason, details.event)) {
      details.cancel();
      return;
    }

    const notify = () => {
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
    };
    // A native swipe finishes in a scroll callback, outside React's discrete
    // events. The SDK checks for refusal next frame. Commit before that check
    // or an accepted swipe springs back open and delays teardown by a spring.
    if (!next && details.reason === 'swipe' && !details.event) flushSync(notify);
    else notify();
  };

  const handleOpenChangeComplete = (next: boolean) => {
    // An offscreen swipe can complete in the primitive's layout effect,
    // before the parent effect runs. Keep close ahead of animation end.
    if (!next) commitOpen();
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
    if (snapToSequentialPoint && stepOnly(snapPoint, details, snapPoints, currentSnapPoint, controller)) return;
    const notify = () => {
      onSnapPointChange?.(snapPoint, details);
      if (details.canceled) return;
      reportedSnapPoint.current = snapPoint;
      setRestingSnapPoint(snapPoint);
      setActiveSnapPoint?.(snapPoint);
    };
    // UI SDK reads the controlled point back immediately, even for native scrollend
    // swipes that have no pointer event. A stale value springs the drawer back.
    if (details.reason === 'swipe' && activeSnapPoint !== undefined) flushSync(notify);
    else notify();
  };

  // Like Radix, the portal's own container wins over the root's, and its `null` means `<body>`.
  const resolvedContainer = portalContainer !== undefined ? portalContainer : container;
  const screenSize = useWindowDimension(projectionAxis(props, open, snapPoints, currentSnapPoint));
  const resolved = resolveDrawer(props, resolvedContainer, snapPoints, currentSnapPoint, screenSize);
  const { projection, overlayDimmed, scrollSnap, nativeEdge } = resolved;
  const resolvedPhysics = React.useMemo(
    () => drawerPhysics(physics, projection, snapToSequentialPoint),
    [physics, projection, snapToSequentialPoint],
  );
  // So they're there by the time a drawer opens.
  React.useEffect(() => {
    foreignLayers.preload();
    if (scrollSnap) nativeScroll.preload();
    if (isIOS()) keyboard.preload();
  }, [scrollSnap]);

  const context: DrawerContextValue = {
    controller,
    present,
    sideways: nativeEdge && direction !== 'top',
    direction,
    snapPoints,
    flickProjection: resolved.nativeProjection,
    customPhysics: !!physics,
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
      controller={controller}
      open={open}
      onOpenChange={handleOpenChange}
      onOpenChangeComplete={handleOpenChangeComplete}
      side={resolved.side}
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
      modalAbove={resolved.modalAbove}
      driver={resolved.driver}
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
