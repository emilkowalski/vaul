import * as React from 'react';
import { DrawerOutlet } from '@ui-sdk/react/drawer';
import { BORDER_RADIUS, WINDOW_TOP_OFFSET, WRAPPER_SELECTOR } from './constants';
import type { DrawerDirection } from './types';
import { useIsomorphicLayoutEffect, useWindowWidth } from './utils';

/** Inline styles the outlet and Vaul write on the wrapper, removed once the drawer has closed. */
const WRAPPER_PROPERTIES = [
  'transform',
  'border-radius',
  'transform-origin',
  'overflow',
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
  const offset = 'calc(env(safe-area-inset-top) + 14px)';

  const keyframes = React.useMemo(
    () => ({
      transform: vertical
        ? ['scale(1) translate3d(0, 0, 0)', `scale(${scale}) translate3d(0, ${offset}, 0)`]
        : ['scale(1) translate3d(0, 0, 0)', `scale(${scale}) translate3d(${offset}, 0, 0)`],
      borderRadius: ['0px', `${BORDER_RADIUS}px`],
    }),
    [vertical, scale],
  );

  return (
    <DrawerOutlet
      keyframes={keyframes}
      render={(props: object) => (
        <WrapperBridge
          outletRef={(props as { ref?: React.Ref<HTMLElement> }).ref}
          origin={vertical ? 'top' : 'left'}
          present={present}
          blackBody={setBackgroundColorOnScale && !noBodyStyles}
        />
      )}
    />
  );
}

type BridgeProps = {
  outletRef: React.Ref<HTMLElement> | undefined;
  origin: 'top' | 'left';
  present: boolean;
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
 * keyframes and `--drawer-*` variables onto it, and clipped to its rounded corners. Once the
 * drawer has fully closed, the wrapper's own inline styles are put back exactly as they were, so
 * it doesn't keep a transform that would trap `position: fixed` children.
 */
function WrapperBridge({ outletRef, origin, present, blackBody }: BridgeProps) {
  const [wrapper, setWrapper] = React.useState<HTMLElement | null>(null);
  // Read when attaching, so a new ref identity on a re-render doesn't reattach mid-animation.
  const latestRef = React.useRef(outletRef);
  latestRef.current = outletRef;

  useIsomorphicLayoutEffect(() => {
    setWrapper(document.querySelector<HTMLElement>(WRAPPER_SELECTOR));
  }, []);

  useIsomorphicLayoutEffect(() => {
    const outletRef = latestRef.current;
    if (!wrapper || !outletRef || !present) return;

    const restoreWrapper = snapshotStyles(wrapper, WRAPPER_PROPERTIES);
    wrapper.style.transformOrigin = origin;
    wrapper.style.overflow = 'hidden';
    const detach = attach(outletRef, wrapper);

    const restoreBody = blackBody ? snapshotStyles(document.body, ['background']) : undefined;
    if (blackBody) document.body.style.background = 'black';

    return () => {
      detach();
      restoreWrapper();
      restoreBody?.();
    };
  }, [wrapper, present, origin, blackBody]);

  return null;
}
