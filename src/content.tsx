import * as React from 'react';
import {
  DrawerContent,
  type DrawerContentProps as PrimitiveContentOptions,
  type DrawerContentState,
} from '@ui-sdk/react/drawer';
import { NESTED_DISPLACEMENT } from './constants';
import { adoptDrawerStyles, attachContainer, attachInsets } from './container-frame';
import { ParentsContext, PortalContext, useDrawerContext } from './context';
import { useDismissCallbacks } from './dismiss';
import { viewportOf } from './dom';
import { retainDragGate } from './drag-gate';
import { useDragCallbacks } from './drag-callbacks';
import { revealFocus, useFocus } from './focus';
import { capHeight, watchFields } from './fields';
import { nativeScroll } from './lazy';
import { followSettle, holdParentStack, startExit } from './stack';
import { mixTranslate, retainSpringKeyframes } from './spring-keyframes';
import type { FocusOutsideEvent, PointerDownOutsideEvent } from './types';
import {
  asChildProps,
  composeRefs,
  renderWith,
  slotOf,
  stateAttribute,
  useIsomorphicLayoutEffect,
  useWindowDimension,
  type AsChild,
} from './utils';

export type ContentProps = Omit<React.ComponentPropsWithoutRef<'div'>, 'children' | 'style'> &
  PrimitiveContentOptions & {
    // Plain nodes and styles, as in v1, so wrappers that render `{children}` (like shadcn/ui's)
    // keep type-checking.
    children?: React.ReactNode;
    style?: React.CSSProperties;
  } & AsChild & {
    /** Like Radix: runs as the drawer opens. `preventDefault()` keeps focus on the drawer itself. */
    onOpenAutoFocus?: (event: Event) => void;
    /** Like Radix: runs as the drawer closes. `preventDefault()` leaves focus where it is. */
    onCloseAutoFocus?: (event: Event) => void;
    /** Like Radix: runs on Escape. `preventDefault()` keeps the drawer open. */
    onEscapeKeyDown?: (event: KeyboardEvent) => void;
    /** Like Radix: runs on a press outside. `preventDefault()` keeps the drawer open. */
    onPointerDownOutside?: (event: PointerDownOutsideEvent) => void;
    /** Like Radix: runs when focus moves outside. */
    onFocusOutside?: (event: FocusOutsideEvent) => void;
    /** Like Radix: runs on a press or focus outside. `preventDefault()` keeps the drawer open. */
    onInteractOutside?: (event: PointerDownOutsideEvent | FocusOutsideEvent) => void;
    /** Keeps the content mounted, hidden, while the drawer is closed. Same as `keepMounted`. */
    forceMount?: true;
  };

/** A ref, so it is in place before UI SDK starts the opening animation. */
const springContent = (el: HTMLElement | null) => {
  if (el) return retainSpringKeyframes(el, 'translate', mixTranslate(el));
};

type ContentWithRef = ContentProps & { ref?: React.Ref<HTMLDivElement> };

/** A page may render one drawer per row. Defer the content's subscriptions
 * and focus effects until it is visible, unless its owner keeps it mounted. */
export function Content(props: ContentWithRef) {
  const { present } = useDrawerContext('Content');
  const portal = React.useContext(PortalContext);
  const keepMounted = props.keepMounted ?? (!!props.forceMount || portal.forceMount);
  if (!present && !keepMounted) return null;
  return <MountedContent {...props} keepMounted={keepMounted} />;
}

function MountedContent({
  asChild,
  children,
  style,
  forceMount: _forceMount,
  keepMounted: staysMounted = false,
  initialFocus,
  finalFocus,
  onOpenAutoFocus,
  onCloseAutoFocus,
  onEscapeKeyDown,
  onPointerDownOutside,
  onFocusOutside,
  onInteractOutside,
  ref,
  ...props
}: ContentWithRef) {
  const {
    direction,
    snapPoints,
    handleOnly,
    autoFocus,
    container,
    dismissHandlers,
    open,
    modal,
    dismissible,
    sideways,
  } = useDrawerContext('Content');
  const parents = React.useContext(ParentsContext);
  const contentRef = React.useRef<HTMLDivElement>(null);
  // With a sideways drawer, UI SDK's sheet is the element around the content that turns it.
  const axisRef = React.useRef<HTMLDivElement>(null);
  // Stack animations and native scroll timelines belong to the SDK sheet.
  const ancestry = React.useMemo(() => [sideways ? axisRef : contentRef, ...parents], [sideways, parents]);
  const { element, children: content } = asChildProps(asChild, children as React.ReactNode);

  Object.assign(dismissHandlers.current, { onEscapeKeyDown, onPointerDownOutside, onFocusOutside, onInteractOutside });

  const focus = useFocus({
    content: contentRef,
    open,
    autoFocus,
    modal,
    initialFocus,
    finalFocus,
    onOpenAutoFocus,
    onCloseAutoFocus,
  });

  const render = renderWith('div', element, stateAttribute, slotOf(props));
  return (
    <DrawerContent
      data-vaul-drawer=""
      data-vaul-drawer-direction={direction}
      data-vaul-snap-points={snapPoints && snapPoints.length > 0 ? 'true' : 'false'}
      data-vaul-custom-container={container ? 'true' : 'false'}
      data-vaul-non-dismissible={dismissible ? undefined : ''}
      data-vaul-handle-only={handleOnly ? '' : undefined}
      data-vaul-delayed-snap-points="false"
      data-vaul-animate="true"
      {...props}
      style={style}
      container={container}
      keepMounted={staysMounted}
      initialFocus={focus.initialFocus}
      finalFocus={focus.finalFocus}
      render={(part: ElementProps, state: DrawerContentState) => (
        <ContentElement
          part={part}
          state={state}
          render={render}
          forwardedRef={ref}
          contentRef={contentRef}
          axisRef={axisRef}
          inlineStyle={style}
        />
      )}
    >
      <ParentsContext.Provider value={ancestry}>{content}</ParentsContext.Provider>
    </DrawerContent>
  );
}

type ElementProps = React.HTMLAttributes<HTMLDivElement> & { ref?: React.Ref<HTMLDivElement> };

type ContentElementProps = {
  /** The props UI SDK renders the content with, its ref among them. */
  part: ElementProps;
  state: DrawerContentState;
  render: (props: ElementProps, state: DrawerContentState) => React.ReactElement;
  forwardedRef: React.Ref<HTMLDivElement> | undefined;
  contentRef: React.RefObject<HTMLDivElement | null>;
  axisRef: React.RefObject<HTMLDivElement | null>;
  inlineStyle: React.CSSProperties | undefined;
};

/**
 * The drawer's element while it's on screen, and everything that follows it: the keyboard, the
 * insets it keeps, its container, the stack of drawers it's part of, and how it lets go.
 * The order of the effects matters; each says what it has to come after.
 */
function ContentElement({ part, state, render, forwardedRef, contentRef, axisRef, inlineStyle }: ContentElementProps) {
  const {
    direction,
    handleOnly,
    container,
    dismissHandlers,
    drag,
    open,
    present,
    overlayRef,
    modal,
    dismissible,
    sideways,
    controller,
    snapPoints,
    flickProjection,
    customPhysics,
  } = useDrawerContext('Content');
  const parents = React.useContext(ParentsContext);
  // Effects follow the element in state, since it can be replaced, as with `asChild`.
  const [node, setContentElement] = React.useState<HTMLDivElement | null>(null);
  // A retained form keeps its DOM and input state. Its measurements and
  // window listeners only need to live through the end of the exit.
  const contentElement = present ? node : null;
  // Stable, so a callback ref isn't detached and reattached on every render. Vaul's come before UI
  // SDK's, which starts the opening animation as it binds.
  const ownRef = React.useMemo(
    () =>
      composeRefs<HTMLDivElement>(forwardedRef, contentRef, setContentElement, sideways ? undefined : springContent),
    [forwardedRef, contentRef, sideways],
  );
  const axisOwnRef = React.useMemo(() => composeRefs<HTMLDivElement>(axisRef, springContent), [axisRef]);
  const outerRef = React.useMemo(
    () => composeRefs<HTMLDivElement>(sideways ? axisOwnRef : ownRef, part.ref),
    [sideways, axisOwnRef, ownRef, part.ref],
  );

  // A side drawer moved by native scrolling still lays out in screen coordinates. UI SDK's sheet
  // gets a height along its turned axis that's the drawer's width, including when responsive
  // styles change that width as the phone turns.
  const sheet = sideways ? contentElement?.closest<HTMLElement>('[data-vaul-axis]') : contentElement;
  useIsomorphicLayoutEffect(() => {
    if (!sideways || !contentElement || !sheet) return;
    const size = () => {
      const width = contentElement.offsetWidth;
      if (width) sheet.style.height = width + 'px';
    };
    size();
    const observer = new ResizeObserver(size);
    observer.observe(contentElement);
    return () => observer.disconnect();
  }, [sideways, contentElement, sheet]);

  React.useEffect(() => (present ? retainDragGate() : undefined), [present]);
  useHandleOnly(contentElement, handleOnly);
  useDismissCallbacks(contentElement, open, dismissHandlers);
  const largest = snapPoints?.[snapPoints.length - 1];
  useIsomorphicLayoutEffect(() => {
    if (!contentElement || !open || !controller || largest === undefined) return;
    return revealFocus(contentElement, controller, largest);
  }, [contentElement, open, controller, largest]);

  // UI SDK recreates its driver in a microtask after applying option changes.
  // Subscribe to the actual driver, including changes while the sheet stays mounted.
  const driver = React.useSyncExternalStore(
    React.useCallback(
      (change) => {
        if (!sheet) return () => {};
        const observer = new MutationObserver(change);
        observer.observe(sheet, { attributes: true, attributeFilter: ['data-driver'] });
        return () => observer.disconnect();
      },
      [sheet],
    ),
    () => sheet?.dataset.driver,
    () => undefined,
  );
  useDragCallbacks(contentElement, drag, driver);

  // Inside a shadow root, the drawer needs Vaul's and UI SDK's styles copied in first.
  useIsomorphicLayoutEffect(() => {
    const root = contentElement?.getRootNode();
    if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) adoptDrawerStyles(root);
  }, [contentElement]);

  // Framed before insets are measured, so a percentage inset resolves against the container.
  useIsomorphicLayoutEffect(() => {
    if (contentElement) return attachContainer(contentElement, container, overlayRef);
  }, [container, contentElement, overlayRef]);

  useIsomorphicLayoutEffect(() => {
    if (open) return holdParentStack(parents);
  }, [open, parents]);

  // Snap points and cancelled swipes don't run the close effect. Check
  // once when the SDK drops data-dragging, before the next paint.
  useIsomorphicLayoutEffect(() => {
    if (!contentElement || !open) return;
    return followSettle(contentElement, overlayRef, parents);
  }, [open, contentElement, overlayRef, parents]);

  // Runs before UI SDK hears of the close, which happens in the root's own layout effect.
  useIsomorphicLayoutEffect(() => {
    if (!sheet || open) return;
    startExit(sheet, overlayRef, parents, drag, customPhysics);
  }, [sheet, open, parents, drag, overlayRef, customPhysics]);

  // In a layout effect, so it's cleaned up as the exit starts.
  useIsomorphicLayoutEffect(() => {
    if (contentElement && open) return watchFields(contentElement, direction, modal === true);
  }, [contentElement, open, direction, modal]);

  useIsomorphicLayoutEffect(() => {
    if (contentElement) return capHeight(contentElement, direction);
  }, [contentElement, direction]);

  useIsomorphicLayoutEffect(() => {
    if (!contentElement || !flickProjection || driver !== 'scroll-snap') return;
    return nativeScroll.use((native) => native.skipStopsOnFlick(contentElement, flickProjection));
  }, [contentElement, flickProjection, driver]);

  useIsomorphicLayoutEffect(() => {
    if (!contentElement || !open || driver !== 'scroll-snap') return;
    return nativeScroll.use((native) => native.attachNativeScroll(contentElement, dismissible));
  }, [contentElement, open, direction, dismissible, driver]);

  // Its viewport stays until the exit is over. A swipe that starts on it would scroll the drawer
  // below out of sight without that drawer hearing of a finger, and so without closing it.
  useIsomorphicLayoutEffect(() => {
    if (!contentElement || open || driver !== 'scroll-snap') return;
    const host = viewportOf(contentElement);
    if (!host) return;
    host.style.pointerEvents = 'none';
    return () => {
      host.style.pointerEvents = 'auto';
    };
  }, [contentElement, open, driver]);

  const inlineStyleRef = React.useRef(inlineStyle);
  inlineStyleRef.current = inlineStyle;
  // A floating drawer keeps its offsets from the screen's edges, as in v1.
  useIsomorphicLayoutEffect(() => {
    if (contentElement) return attachInsets(contentElement, direction, container, () => inlineStyleRef.current);
  }, [contentElement, direction, container]);

  // How much smaller a drawer gets per drawer stacked above it, as in v1. The app's own style wins.
  const crossSize = useWindowDimension(
    !present ? null : direction === 'left' || direction === 'right' ? 'height' : 'width',
  );
  const style = {
    '--vaul-nested-scale-step': crossSize ? NESTED_DISPLACEMENT / crossSize : 0,
    ...part.style,
  } as React.CSSProperties;

  if (!sideways) return render({ ...part, style, ref: outerRef }, state);
  return (
    <div ref={outerRef} data-vaul-axis={direction}>
      <div data-vaul-upright="">
        {render({ ...part, style, ref: ownRef, 'data-driver': 'scroll-snap' } as ElementProps, state)}
      </div>
    </div>
  );
}

/** With `handleOnly`, only presses that start on the handle can drag. See `drag-gate.ts`. */
function useHandleOnly(content: HTMLElement | null, handleOnly: boolean) {
  useIsomorphicLayoutEffect(() => {
    if (!content || !handleOnly) return;
    content.setAttribute('data-drawer-no-drag', '');
    return () => content.removeAttribute('data-drawer-no-drag');
  }, [content, handleOnly]);
}

Content.displayName = 'Drawer.Content';
