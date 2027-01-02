import * as React from 'react';
import {
  DrawerBackdrop,
  DrawerClose,
  DrawerDescription,
  DrawerHandle,
  DrawerTitle,
  DrawerTrigger,
  type DrawerTriggerProps as PrimitiveTriggerOptions,
} from '@ui-sdk/react/drawer';
import { createPortal } from 'react-dom';
import { PortalContext, useDrawerContext } from './context';
import { mixNumber, retainSpringKeyframes } from './spring-keyframes';
import type { Container } from './types';
import {
  asChildProps,
  composeRefs,
  renderWith,
  slotOf,
  stateAttribute,
  useIsomorphicLayoutEffect,
  type AsChild,
} from './utils';

/** The drawer's parts other than `Root` and `Content`, mostly UI SDK's with Radix's `asChild`. */

export type TriggerProps = Omit<React.ComponentPropsWithoutRef<'button'>, 'children'> &
  PrimitiveTriggerOptions &
  AsChild & { children?: React.ReactNode };

export function Trigger({ asChild, children, ...props }: TriggerProps & { ref?: React.Ref<HTMLButtonElement> }) {
  const { element, children: content } = asChildProps(asChild, children);
  return (
    <DrawerTrigger {...props} render={renderWith('button', element, stateAttribute, slotOf(props))}>
      {content}
    </DrawerTrigger>
  );
}

export type PortalProps = {
  children?: React.ReactNode;
  /** Keeps the drawer and its overlay inside this element. See `container` on `Drawer.Root`. */
  container?: Container | null;
  /** Keeps `Drawer.Content` mounted, hidden, while the drawer is closed. */
  forceMount?: true;
};

// Removing a direct child of body invalidates the entire page with common
// sibling selectors (e.g. Tailwind's space-y utilities). Keep one boxless
// parent for every body portal, even on pages with hundreds of drawers.
let portalHost: HTMLElement | null = null;
let portals = 0;

/**
 * Like v1, renders the overlay and content at the end of `document.body`, so the drawer isn't
 * part of a surrounding `<form>`. The drawer still shows in the browser's top layer. With a
 * `container`, it renders into that element instead.
 */
export function Portal({ children, container, forceMount }: PortalProps) {
  const { setPortalContainer, container: rootContainer } = useDrawerContext('Portal');
  const custom = container != null || (container === undefined && !!rootContainer);
  const [host, setHost] = React.useState<HTMLElement | null>(null);

  useIsomorphicLayoutEffect(() => {
    if (custom) return;
    if (!portalHost) {
      portalHost = document.createElement('div');
      portalHost.style.display = 'contents';
      portalHost.dataset.vaulNoElevate = '';
      document.body.appendChild(portalHost);
    }
    portals++;
    setHost(portalHost);
    return () => {
      if (--portals) return;
      portalHost?.remove();
      portalHost = null;
    };
  }, [custom]);
  useIsomorphicLayoutEffect(() => {
    if (container === undefined) return;
    setPortalContainer(container);
    return () => setPortalContainer(undefined);
  }, [container, setPortalContainer]);

  const content = <PortalContext.Provider value={{ forceMount: !!forceMount }}>{children}</PortalContext.Provider>;
  // With a container, UI SDK moves the drawer into it.
  // `null` means no container, as in Radix: the drawer goes to `<body>`, even with one on the root.
  if (custom) return content;
  return host && createPortal(content, host);
}

export type OverlayProps = Omit<React.ComponentPropsWithoutRef<'div'>, 'children'> &
  AsChild & {
    children?: React.ReactNode;
    /** @deprecated Radix's prop. The overlay mounts and unmounts with the content. */
    forceMount?: true;
  };

/** A ref, so it is in place before UI SDK starts the opening animation. */
const springOverlay = (el: HTMLElement | null) => {
  if (el) return retainSpringKeyframes(el, 'opacity', mixNumber);
};

export function Overlay({
  asChild,
  children,
  forceMount: _forceMount,
  ref,
  ...props
}: OverlayProps & { ref?: React.Ref<HTMLDivElement> }) {
  const { snapPoints, modal, open, present, overlayRef, overlayDimmed } = useDrawerContext('Overlay');
  const composedRef = React.useMemo(() => composeRefs(ref, overlayRef, springOverlay), [ref, overlayRef]);
  const { element, children: content } = asChildProps(asChild, children);
  // Like v1, a drawer that leaves the page usable has no overlay to block it.
  if (!present || modal === false) return null;
  const hasSnapPoints = !!snapPoints && snapPoints.length > 0;
  return (
    <DrawerBackdrop
      data-vaul-overlay=""
      data-vaul-snap-points={open && hasSnapPoints ? 'true' : 'false'}
      data-vaul-snap-points-overlay={open && overlayDimmed ? 'true' : 'false'}
      data-vaul-animate="true"
      {...props}
      ref={composedRef}
      render={renderWith('div', element, stateAttribute, slotOf(props))}
    >
      {content}
    </DrawerBackdrop>
  );
}

type HandleElement = HTMLDivElement | HTMLButtonElement;
export type HandleProps = React.HTMLAttributes<HandleElement> & {
  /** When `true`, pressing the handle doesn't move the drawer to its next snap point. */
  preventCycle?: boolean;
};

/**
 * The grabber. With more than one snap point it's a button: a press moves to the next snap point
 * and arrow keys, Home and End step between them. Otherwise it's a decorative bar.
 */
export function Handle({
  preventCycle = false,
  children,
  onClick,
  ref,
  ...props
}: HandleProps & { ref?: React.Ref<HandleElement> }) {
  const { snapPoints, open } = useDrawerContext('Handle');
  const hitArea = (
    <span data-vaul-handle-hitarea="" aria-hidden="true">
      {children}
    </span>
  );

  if (!snapPoints || snapPoints.length < 2) {
    return (
      <div
        ref={ref as React.Ref<HTMLDivElement>}
        data-vaul-handle=""
        data-vaul-drawer-visible={open ? 'true' : 'false'}
        aria-hidden="true"
        onClick={onClick}
        {...props}
      >
        {hitArea}
      </div>
    );
  }

  return (
    <DrawerHandle
      aria-label="Resize drawer"
      data-vaul-handle=""
      data-vaul-drawer-visible={open ? 'true' : 'false'}
      {...(props as React.ComponentPropsWithoutRef<typeof DrawerHandle>)}
      ref={ref as React.Ref<HTMLButtonElement>}
      render={slotOf(props) !== undefined ? renderWith('button', undefined, undefined, slotOf(props)) : undefined}
      onClick={(event: React.MouseEvent<HTMLButtonElement>) => {
        onClick?.(event);
        if (preventCycle) event.preventDefault();
      }}
    >
      {hitArea}
    </DrawerHandle>
  );
}

type PartComponent = React.ComponentType<any>;

/** Wraps a UI SDK part so it also takes Radix's `asChild`. */
function withAsChild<Props extends object, Element extends HTMLElement>(
  Part: PartComponent,
  tag: string,
  displayName: string,
) {
  function Component({
    asChild,
    children,
    ...rest
  }: Props & AsChild & { children?: React.ReactNode; ref?: React.Ref<Element> }) {
    const { element, children: content } = asChildProps(asChild, children);
    return (
      <Part
        {...rest}
        render={element || slotOf(rest) !== undefined ? renderWith(tag, element, undefined, slotOf(rest)) : undefined}
      >
        {content}
      </Part>
    );
  }
  Component.displayName = displayName;
  return Component;
}

export type CloseProps = Omit<React.ComponentPropsWithoutRef<'button'>, 'value' | 'children'> &
  AsChild & {
    /** Reported as `details.returnValue` in `onOpenChange`, and by a controller's `open()`. */
    value?: string | number;
    /** Runs before the drawer closes. A returned Promise keeps it open until it settles. */
    action?: (event: Event | undefined, details: { source: string }) => unknown;
    children?: React.ReactNode;
  };
export type TitleProps = React.ComponentPropsWithoutRef<'h2'> & AsChild;
export type DescriptionProps = React.ComponentPropsWithoutRef<'p'> & AsChild;

const CloseBase = withAsChild<CloseProps, HTMLButtonElement>(DrawerClose, 'button', 'Drawer.Close');

export function Close({ value, ...props }: CloseProps & { ref?: React.Ref<HTMLButtonElement> }) {
  return <CloseBase {...props} value={value === undefined ? undefined : String(value)} />;
}
Close.displayName = 'Drawer.Close';
export const Title = withAsChild<TitleProps, HTMLHeadingElement>(DrawerTitle, 'h2', 'Drawer.Title');
export const Description = withAsChild<DescriptionProps, HTMLParagraphElement>(
  DrawerDescription,
  'p',
  'Drawer.Description',
);

Trigger.displayName = 'Drawer.Trigger';
Overlay.displayName = 'Drawer.Overlay';
Handle.displayName = 'Drawer.Handle';
