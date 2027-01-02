import * as React from 'react';
import { DrawerOutlet } from '@ui-sdk/react/drawer';
import { attachBackground, attachBodyColor, backgroundKeyframes } from './background-core';
import type { DrawerDirection } from './core-types';
import { attachRef, useIsomorphicLayoutEffect, useWindowDimension } from './utils';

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
 *
 * The outlet animates a number, `--vaul-page-expand`, and the wrapper's transform is written in
 * terms of it. Given the transform itself, UI SDK follows a drag by seeking a paused animation of
 * it, and Chrome repaints the whole page for every frame of that: on a long page, most frames of
 * the drag were dropped (#475). It also keeps iOS WebKit from crashing, which it can do when the
 * same element gets accelerated transforms from different scroll timelines. The root has a
 * variable of its own because nested drawers' outlets write `--drawer-expand` onto the same page.
 */
export function ScaledBackground({ direction, present, setBackgroundColorOnScale, noBodyStyles }: BackgroundProps) {
  return (
    <DrawerOutlet
      keyframes={backgroundKeyframes(1, 0)}
      render={(props: object) => (
        <WrapperBridge
          outletRef={(props as { ref?: React.Ref<HTMLElement> }).ref}
          direction={direction}
          present={present}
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
  blackBody: boolean;
};

function WrapperBridge({ outletRef, direction, present, blackBody }: BridgeProps) {
  // Read when attaching, so a new ref identity on a re-render doesn't reattach mid-animation.
  const latestRef = React.useRef(outletRef);
  latestRef.current = outletRef;

  useIsomorphicLayoutEffect(() => {
    const outletRef = latestRef.current;
    if (!outletRef || !present) return;
    return attachBackground(1, direction, (wrapper) => attachRef(outletRef, wrapper));
  }, [present, direction]);

  useIsomorphicLayoutEffect(() => {
    if (present && blackBody) return attachBodyColor();
  }, [present, blackBody]);

  return null;
}

/**
 * A nested drawer steps the page back further. The root keeps its transform, origin and body
 * styles; this drives only the extra scale, using the same timeline as its sheet, through a
 * variable of its own for the same reasons as the root's.
 */
export function NestedBackground({ depth, present }: { depth: number; present: boolean }) {
  const width = useWindowDimension('width');
  const keyframes = React.useMemo(() => backgroundKeyframes(depth, width), [depth, width]);
  return (
    <DrawerOutlet
      keyframes={keyframes}
      render={(props: object) => (
        <NestedBridge depth={depth} outletRef={(props as { ref?: React.Ref<HTMLElement> }).ref} present={present} />
      )}
    />
  );
}

function NestedBridge({ depth, outletRef, present }: Pick<BridgeProps, 'outletRef' | 'present'> & { depth: number }) {
  const latest = React.useRef({ depth, outletRef });
  latest.current = { depth, outletRef };
  useIsomorphicLayoutEffect(() => {
    const { depth, outletRef } = latest.current;
    if (!present || !outletRef) return;
    // Only the root uses the direction. Nested drawers add a uniform scale.
    return attachBackground(depth, 'bottom', (wrapper) => attachRef(outletRef, wrapper));
  }, [present]);
  return null;
}
