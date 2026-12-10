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
};

/**
 * Scales the app's `[data-vaul-drawer-wrapper]` back as the drawer rises, the way iOS steps the
 * page behind a sheet back. It's a UI SDK outlet attached to an element Vaul doesn't render, so it
 * follows every frame of the drawer, including drags and the scroll-snap driver, on the compositor.
 */
export function ScaledBackground({ direction, present, setBackgroundColorOnScale }: BackgroundProps) {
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
          setBackgroundColorOnScale={setBackgroundColorOnScale}
        />
      )}
    />
  );
}

type BridgeProps = {
  outletRef: React.Ref<HTMLElement> | undefined;
  origin: 'top' | 'left';
  present: boolean;
  setBackgroundColorOnScale: boolean;
};

function WrapperBridge({ outletRef, origin, present, setBackgroundColorOnScale }: BridgeProps) {
  const [wrapper, setWrapper] = React.useState<HTMLElement | null>(null);

  useIsomorphicLayoutEffect(() => {
    setWrapper(document.querySelector<HTMLElement>(WRAPPER_SELECTOR));
  }, []);

  // Hand the wrapper to the outlet, which writes the keyframes and `--drawer-*` variables onto it.
  useIsomorphicLayoutEffect(() => {
    if (!wrapper || !outletRef) return;
    if (typeof outletRef === 'function') {
      const cleanup = outletRef(wrapper);
      return () => {
        if (typeof cleanup === 'function') cleanup();
        else outletRef(null);
      };
    }
    (outletRef as React.RefObject<HTMLElement | null>).current = wrapper;
    return () => {
      (outletRef as React.RefObject<HTMLElement | null>).current = null;
    };
  }, [wrapper, outletRef]);

  // While the drawer is on screen the wrapper clips to its rounded corners and scales from its top.
  // Once it has fully closed, every inline style comes off, so the wrapper doesn't keep a transform
  // that would trap `position: fixed` children.
  useIsomorphicLayoutEffect(() => {
    if (!wrapper || !present) return;

    wrapper.style.transformOrigin = origin;
    wrapper.style.overflow = 'hidden';

    const body = document.body;
    const previousBackground = body.style.background;
    if (setBackgroundColorOnScale) {
      body.style.background = 'black';
    }

    return () => {
      WRAPPER_PROPERTIES.forEach((property) => wrapper.style.removeProperty(property));
      if (setBackgroundColorOnScale) {
        body.style.background = previousBackground;
      }
    };
  }, [wrapper, present, origin, setBackgroundColorOnScale]);

  return null;
}
