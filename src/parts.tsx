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
import { mixOpacity, retainSpringKeyframes } from './spring-keyframes';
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

export const Trigger = React.forwardRef<HTMLButtonElement, TriggerProps>(function Trigger(
  { asChild, children, ...props },
  ref,
) {
  const { element, children: content } = asChildProps(asChild, children);
  return (
    <DrawerTrigger {...props} ref={ref} render={renderWith('button', element, stateAttribute, slotOf(props))}>
      {content}
    </DrawerTrigger>
  );
});

export type PortalProps = {
  children?: React.ReactNode;
  /** Keeps the drawer and its overlay inside this element. See `container` on `Drawer.Root`. */
  container?: Container | null;
  /** Keeps `Drawer.Content` mounted, hidden, while the drawer is closed. */
  forceMount?: true;
};

/**
 * Like v1, renders the overlay and content at the end of `document.body`, so the drawer isn't
 * part of a surrounding `<form>`. The drawer still shows in the browser's top layer. With a
 * `container`, it renders into that element instead.
 */
export function Portal({ children, container, forceMount }: PortalProps) {
  const { setPortalContainer, container: rootContainer } = useDrawerContext('Portal');
  const [mounted, setMounted] = React.useState(false);

  useIsomorphicLayoutEffect(() => setMounted(true), []);
  useIsomorphicLayoutEffect(() => {
    if (container === undefined) return;
    setPortalContainer(container);
    return () => setPortalContainer(undefined);
  }, [container, setPortalContainer]);

  const content = <PortalContext.Provider value={{ forceMount: !!forceMount }}>{children}</PortalContext.Provider>;
  // With a container, UI SDK moves the drawer into it.
  // `null` means no container, as in Radix: the drawer goes to `<body>`, even with one on the root.
  if (container != null || (container === undefined && rootContainer)) return content;
  if (!mounted) return null;
  return createPortal(content, document.body);
}

export type OverlayProps = Omit<React.ComponentPropsWithoutRef<'div'>, 'children'> &
  AsChild & {
    children?: React.ReactNode;
    /** @deprecated Radix's prop. The overlay mounts and unmounts with the content. */
    forceMount?: true;
  };

/** A ref, so it is in place before UI SDK starts the opening animation. */
const springOverlay = (el: HTMLElement | null) => {
  if (el) return retainSpringKeyframes(el, 'opacity', mixOpacity);
};

export const Overlay = React.forwardRef<HTMLDivElement, OverlayProps>(function Overlay(
  { asChild, children, forceMount: _forceMount, ...props },
  ref,
) {
  const { snapPoints, modal, open, overlayRef, overlayDimmed } = useDrawerContext('Overlay');
  const composedRef = React.useMemo(() => composeRefs(ref, overlayRef, springOverlay), [ref, overlayRef]);
  const { element, children: content } = asChildProps(asChild, children);
  // Like v1, a drawer that leaves the page usable has no overlay to block it.
  if (modal === false) return null;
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
});

export type HandleProps = React.ComponentPropsWithoutRef<'div'> & {
  /** When `true`, pressing the handle doesn't move the drawer to its next snap point. */
  preventCycle?: boolean;
};

/**
 * The grabber. With more than one snap point it's a button: a press moves to the next snap point
 * and arrow keys, Home and End step between them. Otherwise it's a decorative bar.
 */
export const Handle = React.forwardRef<HTMLDivElement, HandleProps>(function Handle(
  { preventCycle = false, children, onClick, ...props },
  ref,
) {
  const { snapPoints, open } = useDrawerContext('Handle');
  const hitArea = (
    <span data-vaul-handle-hitarea="" aria-hidden="true">
      {children}
    </span>
  );

  if (!snapPoints || snapPoints.length < 2) {
    return (
      <div
        ref={ref}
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
        onClick?.(event as unknown as React.MouseEvent<HTMLDivElement>);
        if (preventCycle) event.preventDefault();
      }}
    >
      {hitArea}
    </DrawerHandle>
  );
});

type PartComponent = React.ComponentType<any>;

/** Wraps a UI SDK part so it also takes Radix's `asChild`. */
function withAsChild<Props extends object, Element extends HTMLElement>(
  Part: PartComponent,
  tag: string,
  displayName: string,
) {
  const Component = React.forwardRef<Element, Props & AsChild & { children?: React.ReactNode }>(function Part_(
    props,
    ref,
  ) {
    const { asChild, children, ...rest } = props;
    const { element, children: content } = asChildProps(asChild, children);
    return (
      <Part
        {...rest}
        ref={ref}
        render={element || slotOf(rest) !== undefined ? renderWith(tag, element, undefined, slotOf(rest)) : undefined}
      >
        {content}
      </Part>
    );
  });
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

export const Close = React.forwardRef<HTMLButtonElement, CloseProps>(function Close({ value, ...props }, ref) {
  return <CloseBase {...props} value={value === undefined ? undefined : String(value)} ref={ref} />;
});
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
