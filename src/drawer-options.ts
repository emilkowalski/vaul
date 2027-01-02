import type { DrawerController, SnapPoint as PrimitiveSnapPoint } from '@ui-sdk/core/drawer';
import type { DialogProps, Container, SnapPoint, OpenChangeDetails, SnapPointChangeDetails } from './core-types';
import { RUBBER_BAND, RUBBER_BAND_DIMENSION } from './constants';
import { isIOS } from './dom';
import { flickProjection, toPrimitive, undimmedSnapPoint } from './snap-points';

// The SDK projects from the release. Limit the entire swipe, including a
// proposed dismissal (index -1), relative to where the sheet started.
export function stepOnly(
  point: SnapPoint | null,
  details: OpenChangeDetails | SnapPointChangeDetails,
  points: SnapPoint[] | undefined,
  current: SnapPoint | undefined,
  controller: DrawerController | undefined,
) {
  if (details.reason !== 'swipe' || !points || !controller) return false;
  const from = points.indexOf(current!);
  const to = point === null ? -1 : points.indexOf(point);
  if (from < 0 || Math.abs(to - from) <= 1) return false;
  details.cancel();
  const next = points[from + Math.sign(to - from)]!;
  controller.setSnapPoint(toPrimitive(next) as PrimitiveSnapPoint, { reason: 'swipe', event: details.event });
  return true;
}

export function projectionAxis<E>(
  props: DialogProps<E>,
  open: boolean,
  points: SnapPoint[] | undefined,
  current: SnapPoint | undefined,
) {
  if (
    !open ||
    props.dismissible === false ||
    props.snapToSequentialPoint ||
    props.physics ||
    !points ||
    points.length < 2 ||
    current !== points[points.length - 1]
  )
    return null;
  return props.direction === 'left' || props.direction === 'right' ? 'width' : 'height';
}

export function drawerPhysics(physics: DialogProps['physics'], projection: number, sequential: boolean) {
  return {
    rubberBand: RUBBER_BAND,
    rubberBandDimension: RUBBER_BAND_DIMENSION,
    ...(projection && { projectionRate: projection / (projection + 1) }),
    ...physics,
    ...(sequential && { skipSnapPoints: false }),
  };
}

/** Resolve the same physical edge, input driver, dimming and flick behavior in every renderer. */
export function resolveDrawer<E>(
  props: DialogProps<E>,
  container: Container | null | undefined,
  snapPoints: SnapPoint[] | undefined,
  currentSnapPoint: SnapPoint | undefined,
  screenSize: number,
) {
  const {
    direction = 'bottom',
    dismissible = true,
    modal = true,
    physics,
    onDrag,
    onRelease,
    handleOnly,
    snapToSequentialPoint,
    driver,
    modalAbove,
    fadeFromIndex,
  } = props;
  const projection = screenSize && currentSnapPoint != null ? flickProjection(currentSnapPoint, screenSize) : 0;
  // A non-modal drawer leaves the page usable, as one with snap points does below an undimmed one, which
  // native scrolling can do on iOS (see below). So it's one that is undimmed all the way up.
  const nonModal =
    modal === false &&
    dismissible &&
    !container &&
    !physics &&
    (direction === 'bottom' || (direction === 'top' && !snapPoints?.length)) &&
    !handleOnly &&
    !snapToSequentialPoint &&
    (driver ? driver !== 'pointer' : !onDrag && !onRelease) &&
    typeof window !== 'undefined' &&
    isIOS() &&
    !!window.matchMedia?.('(hover: none) and (pointer: coarse)').matches &&
    !!window.CSS?.supports('animation-timeline: scroll(self)');
  const resolvedModalAbove =
    modalAbove ??
    (nonModal
      ? snapPoints?.[snapPoints.length - 1] ?? ('content' as SnapPoint)
      : undimmedSnapPoint(snapPoints, fadeFromIndex));
  // Whether the overlay is dimming the page, for v1's `data-vaul-snap-points-overlay`.
  const overlayDimmed =
    !snapPoints?.length ||
    resolvedModalAbove === undefined ||
    snapPoints.indexOf(currentSnapPoint as SnapPoint) > snapPoints.indexOf(resolvedModalAbove);
  // Preserve native pointer events for existing drag callbacks by default.
  // Explicit auto or scroll-snap opts into passive touch tracking instead.
  // The scroll driver only reports refused swipes through negative
  // scrollTop, which browsers can clamp to zero at the first stop.
  // Native momentum can carry past a stop, so sequential snapping stays on the pointer.
  const needsPointer =
    !dismissible || (modal !== true && !nonModal) || !!container || !!physics || !!onDrag || !!onRelease;
  const needsHitArea =
    resolvedModalAbove !== undefined &&
    typeof window !== 'undefined' &&
    isIOS() &&
    !window.CSS?.supports('animation-timeline: scroll(self)');
  const resolvedDriver =
    handleOnly || snapToSequentialPoint || needsHitArea ? 'pointer' : driver ?? (needsPointer ? 'pointer' : 'auto');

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
    !container &&
    typeof window !== 'undefined' &&
    (isIOS() || /iP(hone|ad|od)/.test(window.navigator.userAgent));
  // UI SDK keeps snap points on the pointer driver when the page is usable below a stop
  // (`modalAbove`), since its scroller covers the page. Vaul lets taps through to the page
  // around the drawer there (style.css), so bottom snap points get native scrolling too: on
  // iOS, JavaScript-driven drags are held to 60 Hz while scrolling runs at the screen's rate.
  const nativeSnaps = scrollSnap && !!snapPoints?.length && direction === 'bottom' && props.expandOnScroll !== false;
  return {
    projection,
    overlayDimmed,
    scrollSnap,
    nativeEdge,
    nativeProjection: nativeSnaps ? projection : 0,
    driver: nativeEdge || nativeSnaps || (nonModal && scrollSnap) ? ('scroll-snap' as const) : resolvedDriver,
    side: nativeEdge ? ('bottom' as const) : direction,
    modalAbove: (resolvedModalAbove === undefined ? undefined : toPrimitive(resolvedModalAbove)) as
      | PrimitiveSnapPoint
      | undefined,
  };
}
