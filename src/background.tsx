import * as React from 'react';
import { DrawerOutlet } from '@ui-sdk/react/drawer';
import { BORDER_RADIUS, NESTED_DISPLACEMENT, WINDOW_TOP_OFFSET, WRAPPER_SELECTOR } from './constants';
import { isIOS } from './keyboard';
import { retainSpringKeyframes } from './spring-keyframes';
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

/**
 * Scales the app's `[data-vaul-drawer-wrapper]` back as the drawer rises, the way iOS steps the
 * page behind a sheet back. It's a UI SDK outlet attached to an element Vaul doesn't render, so it
 * follows every frame of the drawer, including drags and the scroll-snap driver.
 */
export function ScaledBackground({ direction, present, setBackgroundColorOnScale, noBodyStyles }: BackgroundProps) {
  const width = useWindowDimension('width');
  const vertical = direction === 'top' || direction === 'bottom';
  const scale = width ? (width - WINDOW_TOP_OFFSET) / width : 1;

  // The wrapper's transform partway through: 0 at rest, 1 with the drawer open.
  const transformAt = React.useCallback(
    (amount: number | string) => {
      const shift = `calc((env(safe-area-inset-top, 0px) + 14px) * ${amount})`;
      const zoom = typeof amount === 'number' ? 1 + (scale - 1) * amount : `calc(1 - ${1 - scale} * ${amount})`;
      return `scale(${zoom}) translate3d(${vertical ? `0px, ${shift}` : `${shift}, 0px`}, 0px)`;
    },
    [vertical, scale],
  );
  // Reusing a wrapper with accelerated transforms from different scroll
  // timelines crashes iOS WebKit. Give the root its own expansion value
  // because nested outlets also write --drawer-expand onto the same page.
  const nativeScale = usesScrollVariables();
  const keyframes = React.useMemo(
    () => ({
      [nativeScale ? '--vaul-page-expand' : 'transform']: nativeScale ? [0, 1] : [transformAt(0), transformAt(1)],
    }),
    [nativeScale, transformAt],
  );

  return (
    <DrawerOutlet
      keyframes={keyframes}
      render={(props: object) => (
        <WrapperBridge
          outletRef={(props as { ref?: React.Ref<HTMLElement> }).ref}
          direction={direction}
          present={present}
          transformAt={transformAt}
          nativeScale={nativeScale}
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
  transformAt: (amount: number | string) => string;
  blackBody: boolean;
  nativeScale: boolean;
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
function WrapperBridge({ outletRef, direction, present, transformAt, blackBody, nativeScale }: BridgeProps) {
  // Read when attaching, so a new ref identity on a re-render doesn't reattach mid-animation.
  const latestRef = React.useRef(outletRef);
  latestRef.current = outletRef;
  const latestTransformAt = React.useRef(transformAt);
  latestTransformAt.current = transformAt;

  useIsomorphicLayoutEffect(() => {
    const outletRef = latestRef.current;
    if (!outletRef || !present) return;
    // Looked up on each open, like v1, so a wrapper mounted after the drawer is found too.
    const wrapper = document.querySelector<HTMLElement>(WRAPPER_SELECTOR);
    if (!wrapper) return;

    const restoreWrapper = saveLayer(wrapper, WRAPPER_PROPERTIES);
    frameToScreen(wrapper, direction);
    const releaseSprings = retainSpringKeyframes(
      wrapper,
      'transform',
      () => (amount) => latestTransformAt.current(amount),
    );
    const detach = attach(outletRef, wrapper);

    return () => {
      detach();
      releaseSprings();
      restoreWrapper();
    };
  }, [present, direction, nativeScale]);

  useIsomorphicLayoutEffect(() => {
    if (!present || !blackBody || !document.querySelector(WRAPPER_SELECTOR)) return;
    const restore = snapshotStyles(document.body, ['background']);
    document.body.style.background = 'var(--vaul-background-color, black)';
    return restore;
  }, [present, blackBody]);

  useIsomorphicLayoutEffect(() => {
    if (!nativeScale || !present) return;
    const wrapper = document.querySelector<HTMLElement>(WRAPPER_SELECTOR);
    if (wrapper) wrapper.style.transform = transformAt('var(--vaul-page-expand)');
  }, [present, direction, nativeScale, transformAt]);

  return null;
}

function usesScrollVariables() {
  return typeof window !== 'undefined' && isIOS();
}

// Let the root keep its transform, scroll origin and body styles. A child
// drives only the additional scale, using the same timeline as its sheet.
export function NestedBackground({ depth, present }: { depth: number; present: boolean }) {
  const width = useWindowDimension('width');
  const step = width > WINDOW_TOP_OFFSET ? NESTED_DISPLACEMENT / (width - WINDOW_TOP_OFFSET) : 0;
  const nativeScale = usesScrollVariables();
  const keyframes = React.useMemo(() => {
    const scaleAt = (level: number) => String(Math.max(0, 1 - level * step));
    return { [nativeScale ? '--vaul-page-scale' : 'scale']: [scaleAt(depth - 2), scaleAt(depth - 1)] };
  }, [depth, step, nativeScale]);
  return (
    <DrawerOutlet
      keyframes={keyframes}
      render={(props: object) => (
        <NestedBridge
          nativeScale={nativeScale}
          outletRef={(props as { ref?: React.Ref<HTMLElement> }).ref}
          present={present}
        />
      )}
    />
  );
}

function NestedBridge({ outletRef, present, nativeScale }: Pick<BridgeProps, 'outletRef' | 'present' | 'nativeScale'>) {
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
    if (nativeScale) wrapper.style.scale = 'var(--vaul-page-scale)';
    wrapper.style.setProperty('--vaul-background-progress', '1');
    const detach = attach(latest.current, wrapper);
    return () => {
      detach();
      restore();
    };
  }, [present, nativeScale]);
  return null;
}
