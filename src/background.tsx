import * as React from 'react';
import { DrawerOutlet } from '@ui-sdk/react/drawer';
import { BORDER_RADIUS, NESTED_DISPLACEMENT, WINDOW_TOP_OFFSET, WRAPPER_SELECTOR } from './constants';
import { mixNumber, retainSpringKeyframes } from './spring-keyframes';
import type { DrawerDirection } from './types';
import { useIsomorphicLayoutEffect, useWindowDimension } from './utils';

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

type BackgroundProps = {
  direction: DrawerDirection;
  /** Whether the drawer is on screen, including while it animates out. */
  present: boolean;
  setBackgroundColorOnScale: boolean;
  /** v1's opt-out from Vaul touching `body`, which also keeps its background as it is. */
  noBodyStyles: boolean;
};

/** The outlet's own progress values on the page. See `ScaledBackground`. */
const PAGE_EXPAND = { '--vaul-page-expand': [0, 1] };

/**
 * Scales the app's `[data-vaul-drawer-wrapper]` back as the drawer rises, the way iOS steps the
 * page behind a sheet back. It's a UI SDK outlet attached to an element Vaul doesn't render, so it
 * follows every frame of the drawer, including drags and the scroll-snap driver.
 *
 * The outlet animates a number, `--vaul-page-expand`, and the wrapper's transform is written in
 * terms of it. Given the transform itself, UI SDK follows a drag by seeking a paused animation of
 * it, and Chrome repaints the whole page for every frame of that: on a long page, most frames of
 * the drag were dropped (#475). It also keeps iOS WebKit from crashing, which it can do when the
 * same element gets accelerated transforms from different scroll timelines. The root has a
 * variable of its own because nested drawers' outlets write `--drawer-expand` onto the same page.
 */
export function ScaledBackground({ direction, present, setBackgroundColorOnScale, noBodyStyles }: BackgroundProps) {
  const width = useWindowDimension('width');
  const vertical = direction === 'top' || direction === 'bottom';
  const scale = width ? (width - WINDOW_TOP_OFFSET) / width : 1;
  const amount = 'var(--vaul-page-expand)';
  const shift = `calc((env(safe-area-inset-top, 0px) + 14px) * ${amount})`;
  const transform = `scale(calc(1 - ${1 - scale} * ${amount})) translate3d(${
    vertical ? `0px, ${shift}` : `${shift}, 0px`
  }, 0px)`;

  return (
    <DrawerOutlet
      keyframes={PAGE_EXPAND}
      render={(props: object) => (
        <WrapperBridge
          outletRef={(props as { ref?: React.Ref<HTMLElement> }).ref}
          direction={direction}
          present={present}
          transform={transform}
          blackBody={setBackgroundColorOnScale && !noBodyStyles}
        />
      )}
    />
  );
}

type BridgeProps = {
  outletRef: React.Ref<HTMLElement> | undefined;
  direction: DrawerDirection;
  present: boolean;
  /** The wrapper's transform, in terms of `--vaul-page-expand`. */
  transform: string;
  blackBody: boolean;
};

/** Saves an element's inline values for some properties, priorities included, to put back later. */
function snapshotStyles(el: HTMLElement, properties: string[]) {
  const saved = properties.map((property) => ({
    property,
    value: el.style.getPropertyValue(property),
    priority: el.style.getPropertyPriority(property),
  }));
  return () =>
    saved.forEach(({ property, value, priority }) => {
      if (value) el.style.setProperty(property, value, priority);
      else el.style.removeProperty(property);
    });
}

// A route change can unmount the root before its children. Always unwind
// the shared wrapper in reverse order, even when React cleans up root first.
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
 * The corners follow `--drawer-progress`, which the outlet writes, rather than being one of its
 * keyframes: next to `transform`, they'd take that off the compositor. `overflow: hidden` would
 * also unstick `position: sticky` headers.
 */
function frameToScreen(wrapper: HTMLElement, direction: DrawerDirection) {
  const rect = wrapper.getBoundingClientRect();
  const { innerWidth, innerHeight } = wrapper.ownerDocument.defaultView ?? window;
  const vertical = direction === 'top' || direction === 'bottom';
  const x = vertical ? innerWidth / 2 - rect.left : -rect.left;
  const y = vertical ? -rect.top : innerHeight / 2 - rect.top;
  // Under a bottom drawer the page runs on past the screen, behind the browser's toolbars.
  const below = direction === 'bottom' ? innerHeight : 0;
  const top = Math.max(0, -rect.top);
  const bottom = Math.max(0, rect.bottom - innerHeight - below);
  wrapper.style.transformOrigin = `${x}px ${y}px`;
  wrapper.style.clipPath = `inset(${top}px 0px ${bottom}px round calc(var(--vaul-background-progress, var(--drawer-progress, 0)) * var(--vaul-background-radius, ${BORDER_RADIUS}px)))`;
}

function attach(ref: React.Ref<HTMLElement>, el: HTMLElement) {
  if (typeof ref === 'function') {
    const cleanup = ref(el);
    return () => {
      if (typeof cleanup === 'function') cleanup();
      else ref(null);
    };
  }
  (ref as React.RefObject<HTMLElement | null>).current = el;
  return () => {
    (ref as React.RefObject<HTMLElement | null>).current = null;
  };
}

/**
 * Only while the drawer is on screen is the wrapper handed to the outlet, which writes the
 * keyframes and `--drawer-*` variables onto it, and clipped to the screen. Once the
 * drawer has fully closed, the wrapper's own inline styles are put back exactly as they were, so
 * it doesn't keep a transform that would trap `position: fixed` children.
 */
function WrapperBridge({ outletRef, direction, present, transform, blackBody }: BridgeProps) {
  // Read when attaching, so a new ref identity on a re-render doesn't reattach mid-animation.
  const latestRef = React.useRef(outletRef);
  latestRef.current = outletRef;

  useIsomorphicLayoutEffect(() => {
    const outletRef = latestRef.current;
    if (!outletRef || !present) return;
    // Looked up on each open, like v1, so a wrapper mounted after the drawer is found too.
    const wrapper = document.querySelector<HTMLElement>(WRAPPER_SELECTOR);
    if (!wrapper) return;

    const restoreWrapper = saveLayer(wrapper, WRAPPER_PROPERTIES);
    frameToScreen(wrapper, direction);
    // Written out as keyframes like the drawer's and the overlay's, so it starts along with them.
    const releaseSprings = retainSpringKeyframes(wrapper, '--vaul-page-expand', mixNumber);
    const detach = attach(outletRef, wrapper);

    return () => {
      detach();
      releaseSprings();
      restoreWrapper();
    };
  }, [present, direction]);

  useIsomorphicLayoutEffect(() => {
    if (!present || !blackBody || !document.querySelector(WRAPPER_SELECTOR)) return;
    const restore = snapshotStyles(document.body, ['background']);
    document.body.style.background = 'var(--vaul-background-color, black)';
    return restore;
  }, [present, blackBody]);

  // After the wrapper's own styles are saved above, which a change of direction puts back. Written
  // again when the window resizes.
  useIsomorphicLayoutEffect(() => {
    if (!present) return;
    const wrapper = document.querySelector<HTMLElement>(WRAPPER_SELECTOR);
    if (wrapper) wrapper.style.transform = transform;
  }, [present, direction, transform]);

  return null;
}

/**
 * A nested drawer steps the page back further. The root keeps its transform, origin and body
 * styles; this drives only the extra scale, using the same timeline as its sheet, through a
 * variable of its own for the same reasons as the root's.
 */
export function NestedBackground({ depth, present }: { depth: number; present: boolean }) {
  const width = useWindowDimension('width');
  const step = width > WINDOW_TOP_OFFSET ? NESTED_DISPLACEMENT / (width - WINDOW_TOP_OFFSET) : 0;
  const keyframes = React.useMemo(() => {
    const scaleAt = (level: number) => String(Math.max(0, 1 - level * step));
    return { '--vaul-page-scale': [scaleAt(depth - 2), scaleAt(depth - 1)] };
  }, [depth, step]);
  return (
    <DrawerOutlet
      keyframes={keyframes}
      render={(props: object) => (
        <NestedBridge outletRef={(props as { ref?: React.Ref<HTMLElement> }).ref} present={present} />
      )}
    />
  );
}

function NestedBridge({ outletRef, present }: Pick<BridgeProps, 'outletRef' | 'present'>) {
  const latest = React.useRef(outletRef);
  latest.current = outletRef;
  useIsomorphicLayoutEffect(() => {
    if (!present || !latest.current) return;
    const wrapper = document.querySelector<HTMLElement>(WRAPPER_SELECTOR);
    if (!wrapper) return;
    // The outlet also writes its own progress variables. Keep the page
    // rounded and restore the parent's exact state when this level leaves.
    const restore = saveLayer(wrapper, [
      'scale',
      '--vaul-page-scale',
      '--vaul-background-progress',
      '--drawer-progress',
      '--drawer-dim',
      '--drawer-expand',
    ]);
    wrapper.style.scale = 'var(--vaul-page-scale)';
    wrapper.style.setProperty('--vaul-background-progress', '1');
    const detach = attach(latest.current, wrapper);
    return () => {
      detach();
      restore();
    };
  }, [present]);
  return null;
}
