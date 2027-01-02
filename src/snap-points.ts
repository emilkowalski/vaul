import type { SnapPoint } from './core-types';

/**
 * Translating between v1's snap points and UI SDK's. v1 read a unitless string like `'200'` as
 * pixels and accepted its points in any order; UI SDK wants units, and the order it's given.
 */

/** All fractions or all pixel numbers are put in order, as v1 did, so `fadeFromIndex` counts up. */
export function sortSnapPoints(points: SnapPoint[] | undefined) {
  if (!points?.length) return points;
  const fractions = points.every((point) => typeof point === 'number' && point <= 1);
  const pixels = points.every((point) => typeof point === 'number' && point > 1);
  if (!fractions && !pixels) return points;
  return [...points].sort((a, b) => Number(a) - Number(b));
}

export function toPrimitive(point: SnapPoint): SnapPoint {
  return typeof point === 'string' && /^\d+(\.\d+)?$/.test(point.trim()) ? `${point.trim()}px` : point;
}

/** Back to the value the app passed, like `'200'` for UI SDK's `'200px'`. */
export function fromPrimitive(points: SnapPoint[] | undefined, point: SnapPoint): SnapPoint {
  return points?.find((candidate) => toPrimitive(candidate) === point) ?? point;
}

/**
 * The snap point at or below which the page stays undimmed, from `fadeFromIndex`. v1 left the
 * overlay transparent below that index but still blocked the page; now the page stays usable.
 */
export function undimmedSnapPoint(points: SnapPoint[] | undefined, fadeFromIndex: number | undefined) {
  if (!points || points.length < 2) return undefined;
  const index = fadeFromIndex ?? points.length - 1;
  return index > 0 ? points[Math.min(index, points.length) - 1] : undefined;
}

/**
 * How far a flick projects from `point`, for UI SDK's `projectionRate`. From the highest stop, a
 * v1-style 2px/ms flick over about a fifth of the drawer should reach closed, even on a tall
 * screen; the SDK projects velocity by rate / (1 - rate), which is normally just 99ms.
 */
export function flickProjection(point: SnapPoint, screenSize: number) {
  // For content-sized stops the viewport is an upper bound.
  let size = screenSize;
  if (typeof point === 'number') size = point <= 1 ? point * screenSize : point;
  else if (point.endsWith('%')) size = (parseFloat(point) / 100) * screenSize;
  else if (point.endsWith('px') || Number.isFinite(Number(point))) size = parseFloat(point);
  return Math.max(99, 0.4 * Math.min(size, screenSize));
}
