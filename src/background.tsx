import * as React from 'react';
import { DrawerOutlet } from '@ui-sdk/react/drawer';
import { BORDER_RADIUS, WINDOW_TOP_OFFSET, WRAPPER_SELECTOR } from './constants';
import { retainSpringKeyframes } from './spring-keyframes';
import type { DrawerDirection } from './types';
import { useIsomorphicLayoutEffect, useWindowWidth } from './utils';

/** Inline styles the outlet and Vaul write on the wrapper, removed once the drawer has closed. */
const WRAPPER_PROPERTIES = [
  'transform',
  'transform-origin',
  'clip-path',
  '--drawer-progress',
  '--drawer-dim',
  '--drawer-expand',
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
 * follows every frame of the drawer, including drags and the scroll-snap driver, on the compositor.
 */
export function ScaledBackground({ direction, present, setBackgroundColorOnScale, noBodyStyles }: BackgroundProps) {
  const width = useWindowWidth();
  const vertical = direction === 'top' || direction === 'bottom';
  const scale = width ? (width - WINDOW_TOP_OFFSET) / width : 1;

  // The wrapper's transform partway through: 0 at rest, 1 with the drawer open.
  const transformAt = React.useCallback(
    (amount: number) => {
      const shift = `calc((env(safe-area-inset-top, 0px) + 14px) * ${amount})`;
      return `scale(${1 + (scale - 1) * amount}) translate3d(${vertical ? `0px, ${shift}` : `${shift}, 0px`}, 0px)`;
    },
    [vertical, scale],
  );
  const keyframes = React.useMemo(() => ({ transform: [transformAt(0), transformAt(1)] }), [transformAt]);

  return (
    <DrawerOutlet
      keyframes={keyframes}
      render={(props: object) => (
        <WrapperBridge
          outletRef={(props as { ref?: React.Ref<HTMLElement> }).ref}
          direction={direction}
          present={present}
          transformAt={transformAt}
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
  transformAt: (amount: number) => string;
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
  wrapper.style.clipPath = `inset(${top}px 0px ${bottom}px round calc(var(--drawer-progress, 0) * ${BORDER_RADIUS}px))`;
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
function WrapperBridge({ outletRef, direction, present, transformAt, blackBody }: BridgeProps) {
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

    const restoreWrapper = snapshotStyles(wrapper, WRAPPER_PROPERTIES);
    frameToScreen(wrapper, direction);
    const releaseSprings = retainSpringKeyframes(
      wrapper,
      'transform',
      () => (amount) => latestTransformAt.current(amount),
    );
    const detach = attach(outletRef, wrapper);

    const restoreBody = blackBody ? snapshotStyles(document.body, ['background']) : undefined;
    if (blackBody) document.body.style.background = 'black';

    return () => {
      detach();
      releaseSprings();
      restoreWrapper();
      restoreBody?.();
    };
  }, [present, direction, blackBody]);

  return null;
}
