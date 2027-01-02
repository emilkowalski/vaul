import type { DrawerKeyframes } from '@ui-sdk/core/drawer';
import { BORDER_RADIUS, NESTED_DISPLACEMENT, WINDOW_TOP_OFFSET, WRAPPER_SELECTOR } from './constants';
import type { DrawerDirection } from './core-types';
import { isIOS, snapshotStyles } from './dom';
import { mixNumber, retainSpringKeyframes } from './spring-keyframes';

/** Inline styles the outlet and Vaul write on the wrapper, removed once the drawer has closed. */
const WRAPPER_PROPERTIES = [
  'transform',
  'transform-origin',
  'clip-path',
  '--drawer-progress',
  '--drawer-dim',
  '--drawer-expand',
  '--vaul-page-expand',
];

/** The outlet's own progress values on the page. See `ScaledBackground`. */
const PAGE_EXPAND = { '--vaul-page-expand': [0, 1] };

/**
 * A closing drawer's outlet clears the variables it animated, after the page has been handed back
 * to the drawer below. Neighbouring levels alternate between two, so that never clears the one the
 * drawer below is still scaling the page with.
 */
const PAGE_SCALE = ['--vaul-page-scale', '--vaul-page-scale-alt'] as const;

export function backgroundKeyframes(depth: number, width: number): DrawerKeyframes {
  if (depth === 1) return PAGE_EXPAND;
  const step = width > WINDOW_TOP_OFFSET ? NESTED_DISPLACEMENT / (width - WINDOW_TOP_OFFSET) : 0;
  const scaleAt = (level: number) => String(Math.max(0, 1 - level * step));
  return { [PAGE_SCALE[depth % 2]!]: [scaleAt(depth - 2), scaleAt(depth - 1)] };
}

// A route change can unmount the root before its children. Always unwind
// the shared wrapper in reverse order, even when the root is cleaned up first.
const wrapperLayers = new WeakMap<HTMLElement, { restore: () => void; removed: boolean }[]>();

function saveLayer(wrapper: HTMLElement, properties: string[]) {
  const layers = wrapperLayers.get(wrapper) ?? [];
  const layer = { restore: snapshotStyles(wrapper, properties), removed: false };
  layers.push(layer);
  wrapperLayers.set(wrapper, layers);
  return () => {
    layer.removed = true;
    while (layers[layers.length - 1]?.removed) layers.pop()!.restore();
    if (!layers.length) wrapperLayers.delete(wrapper);
  };
}

/**
 * The wrapper scales from the top (or left) edge of the screen and is clipped to the part of it
 * on screen, so a page scrolled down gets the same rounded corners as one at its top. v1 got that
 * by pinning `body`, which lost the scroll position in Safari.
 *
 * A child outlet can clear the shared progress variable on teardown. The parent's own
 * expansion keeps the corners rounded through that handoff. Progress also rounds a
 * sheet at partial stops. Clipping preserves sticky headers.
 */
function frameToScreen(wrapper: HTMLElement, direction: DrawerDirection) {
  // A resize can happen mid-spring. Measure the unscaled box, including when a
  // nested drawer is applying an additional scale.
  const nested = wrapper.style.scale;
  wrapper.style.transform = 'none';
  if (nested) wrapper.style.scale = 'none';
  const rect = wrapper.getBoundingClientRect();
  if (nested) wrapper.style.scale = nested;
  const { innerWidth, innerHeight } = wrapper.ownerDocument.defaultView ?? window;
  const vertical = direction === 'top' || direction === 'bottom';
  const x = vertical ? innerWidth / 2 - rect.left : -rect.left;
  const y = vertical ? -rect.top : innerHeight / 2 - rect.top;
  // Under a bottom drawer the page runs on past the screen, behind the browser's toolbars.
  const below = direction === 'bottom' ? innerHeight : 0;
  const top = Math.max(0, -rect.top);
  const bottom = Math.max(0, rect.bottom - innerHeight - below);
  const width = innerWidth;
  const scale = width ? (width - WINDOW_TOP_OFFSET) / width : 1;
  const amount = 'var(--vaul-page-expand)';
  const shift = `calc((env(safe-area-inset-top, 0px) + 14px) * ${amount})`;
  wrapper.style.transform = `scale(calc(1 - ${1 - scale} * ${amount})) translate3d(${
    vertical ? `0px, ${shift}` : `${shift}, 0px`
  }, 0px)`;

  wrapper.style.transformOrigin = `${x}px ${y}px`;
  wrapper.style.clipPath = `inset(${top}px 0px ${bottom}px round calc(var(--vaul-background-progress, max(var(--vaul-page-expand), var(--drawer-progress, 0))) * var(--vaul-background-radius, ${BORDER_RADIUS}px)))`;
}

/**
 * Only while the drawer is on screen is the wrapper handed to the outlet, which writes the
 * keyframes and `--drawer-*` variables onto it, and clipped to the screen. Once the
 * drawer has fully closed, the wrapper's own inline styles are put back exactly as they were, so
 * it doesn't keep a transform that would trap `position: fixed` children.
 */
export function attachBackground(
  depth: number,
  direction: DrawerDirection,
  bind: (wrapper: HTMLElement) => void | (() => void),
): undefined | (() => void) {
  // Looked up on each open, like v1, so a wrapper mounted after the drawer is found too.
  const wrapper = document.querySelector<HTMLElement>(WRAPPER_SELECTOR);
  if (!wrapper) return;

  if (depth !== 1) {
    // The outlet also writes its own progress variables. Keep the page
    // rounded and restore the parent's exact state when this level leaves.
    const restore = saveLayer(wrapper, [
      'scale',
      ...PAGE_SCALE,
      '--vaul-background-progress',
      '--drawer-progress',
      '--drawer-dim',
      '--drawer-expand',
    ]);
    wrapper.style.scale = `var(${PAGE_SCALE[depth % 2]})`;
    wrapper.style.setProperty('--vaul-background-progress', '1');
    const detach = bind(wrapper);
    return () => {
      detach?.();
      restore();
    };
  }

  const restoreWrapper = saveLayer(wrapper, WRAPPER_PROPERTIES);
  const resize = () => frameToScreen(wrapper, direction);
  resize();
  window.addEventListener('resize', resize);
  // Written out as keyframes like the drawer's and the overlay's, so it starts along with them.
  const releaseSprings = retainSpringKeyframes(wrapper, '--vaul-page-expand', mixNumber);
  const detach = bind(wrapper);

  return () => {
    detach?.();
    window.removeEventListener('resize', resize);
    releaseSprings();
    restoreWrapper();
  };
}

export function attachBodyColor(): undefined | (() => void) {
  if (!document.querySelector(WRAPPER_SELECTOR)) return;
  const restore = saveLayer(document.body, ['background-color', 'background-image']);
  document.body.style.backgroundImage = 'none';
  document.body.style.backgroundColor = 'var(--vaul-background-color, black)';
  return () => {
    restore();
    if (isIOS()) window.setTimeout(refreshStatusBar, STATUS_BAR_DELAY);
  };
}

/** How long Safari takes to pass on that the overlay is gone, with some to spare. At 50ms it's too early. */
const STATUS_BAR_DELAY = 150;

/**
 * Safari colors its status bar like the top of the page. The last look it takes is at the overlay as it
 * fades out, which leaves a gray strip there for good. It looks again when the body's color changes, if
 * only by one step, which can't be seen. Its opacity doesn't count.
 */
function refreshStatusBar() {
  const { body, documentElement } = document;
  // Another drawer has the body by now, and will do the same once it closes.
  if (wrapperLayers.has(body)) return;
  const color = [body, documentElement]
    .map((el) => getComputedStyle(el).backgroundColor)
    .find((color) => color !== 'rgba(0, 0, 0, 0)');
  const restore = saveLayer(body, ['background-color']);
  body.style.backgroundColor = `rgb(from ${color ?? 'Canvas'} abs(r - 1) abs(g - 1) abs(b - 1))`;
  requestAnimationFrame(() => requestAnimationFrame(restore));
}
