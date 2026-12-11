/**
 * UI SDK animates its springs as `linear(…)` easings, which Safari only runs on the main thread,
 * where an opening drawer competes with React mounting it. The same curve written out as
 * keyframes runs on the compositor, so this rewrites an element's animations that way.
 */

/** For an animation's two values, the value at each point between them, or `null` to leave it be. */
type Mix = (from: string, to: string) => ((amount: number) => string) | null;

/** Rewrites the springs on an element until the returned function is called. */
export function retainSpringKeyframes(el: HTMLElement, property: 'translate' | 'transform' | 'opacity', mix: Mix) {
  if (typeof el.animate !== 'function' || Object.prototype.hasOwnProperty.call(el, 'animate')) return () => {};
  const animate = el.animate;
  el.animate = function (this: HTMLElement, keyframes, options) {
    const rewritten = rewrite(keyframes, options, property, mix);
    return rewritten ? animate.call(this, ...rewritten) : animate.call(this, keyframes, options);
  } as HTMLElement['animate'];
  return () => {
    delete (el as { animate?: unknown }).animate;
  };
}

function rewrite(
  keyframes: Parameters<HTMLElement['animate']>[0],
  options: Parameters<HTMLElement['animate']>[1],
  property: string,
  mix: Mix,
): [PropertyIndexedKeyframes, KeyframeAnimationOptions] | null {
  if (!keyframes || Array.isArray(keyframes) || typeof options !== 'object' || options.pseudoElement) return null;
  // Scroll-linked ones follow the finger through the browser's own timeline.
  if ('timeline' in options) return null;
  const values = (keyframes as Record<string, unknown>)[property];
  if (Object.keys(keyframes).length !== 1 || !Array.isArray(values) || values.length !== 2) return null;
  const stops = /^linear\((.*)\)$/
    .exec(options.easing ?? '')?.[1]
    ?.split(',')
    .map(Number);
  if (!stops || stops.length < 3 || stops.some(Number.isNaN)) return null;
  startNow(stops);
  const at = mix(String(values[0]), String(values[1]));
  if (!at) return null;
  return [{ [property]: stops.map(at) } as PropertyIndexedKeyframes, { ...options, easing: 'linear' }];
}

/**
 * The overlay and the page behind wait while a drawer opening from 120px below the screen comes
 * into view. It rises from the edge (see `mixTranslate`), so they start along with it.
 */
function startNow(stops: number[]) {
  const first = stops.findIndex((stop) => stop > 0);
  if (stops[0] !== 0 || first < 2) return;
  const until = Math.min(first * 2, stops.length - 1);
  for (let index = 1; index < until; index++) stops[index] = (stops[until]! * index) / until;
}

const round = (value: number) => Math.round(value * 1e4) / 1e4;

export const mixOpacity: Mix = (from, to) => (amount) => String(round(+from + (+to - +from) * amount));

const parseTranslate = (value: string) => {
  const match = /^(-?[\d.]+)(?:px)?(?: (-?[\d.]+)(?:px)?)?$/.exec(value);
  return match && ([Number(match[1]), Number(match[2] ?? 0)] as const);
};

/**
 * UI SDK opens a bottom drawer from 120px below the screen, which is right for closing behind the
 * browser's toolbars, but as it opens those frames look like a delay. It rises from the edge.
 */
export function mixTranslate(el: HTMLElement): Mix {
  return (from, to) => {
    const start = parseTranslate(from);
    const end = parseTranslate(to);
    if (!start || !end) return null;
    let y = start[1];
    if (end[1] < y && el.getAttribute('data-vaul-drawer-direction') === 'bottom') {
      const { marginTop, marginBottom } = getComputedStyle(el);
      const gap = el.dataset.driver === 'scroll-snap' ? -parseFloat(marginTop) : parseFloat(marginBottom);
      y = Math.max(end[1], Math.min(y, el.offsetHeight + (gap || 0)));
    }
    return (amount) => `${round(start[0] + (end[0] - start[0]) * amount)}px ${round(y + (end[1] - y) * amount)}px`;
  };
}
