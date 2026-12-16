import * as React from 'react';
import {
  DrawerContent,
  type DrawerContentProps as PrimitiveContentOptions,
  type DrawerContentState,
} from '@ui-sdk/react/drawer';
import { NESTED_DISPLACEMENT } from './constants';
import { adoptDrawerStyles, frameToContainer, keepInsets, wantsContainerBox } from './container-frame';
import { ParentsContext, PortalContext, useDrawerContext } from './context';
import { useDismissCallbacks } from './dismiss';
import { boxOf, viewportOf } from './dom';
import { retainDragGate } from './drag-gate';
import { useDragCallbacks, type DragCallbacks } from './drag-callbacks';
import { useFocus } from './focus';
import { capHeight, followKeyboard } from './keyboard';
import { nativeScroll } from './lazy';
import {
  alignRelease,
  captureInterruptedEntry,
  expectExit,
  mixTranslate,
  retainSpringKeyframes,
} from './spring-keyframes';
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

/**
 * `Drawer.Content` hands UI SDK its options and stays light, since a page can hold many closed
 * drawers. What the open drawer needs is in `ContentElement`, which UI SDK renders only while the
 * drawer is on screen (or kept mounted).
 */
export function Content({
  asChild,
  children,
  style,
  forceMount,
  keepMounted,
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
}: ContentProps & { ref?: React.Ref<HTMLDivElement> }) {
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
  const portal = React.useContext(PortalContext);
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

  const staysMounted = keepMounted ?? (!!forceMount || portal.forceMount);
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
          trackContent={focus.trackContent}
          inlineStyle={style}
          retained={staysMounted}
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
  trackContent: (el: HTMLElement | null) => void;
  inlineStyle: React.CSSProperties | undefined;
  /** Whether the content stays mounted while closed. */
  retained: boolean;
};

/**
 * The drawer's element while it's on screen, and everything that follows it: the keyboard, the
 * insets it keeps, its container, the stack of drawers it's part of, and how it lets go.
 * The order of the effects matters; each says what it has to come after.
 */
function ContentElement({
  part,
  state,
  render,
  forwardedRef,
  contentRef,
  axisRef,
  trackContent,
  inlineStyle,
  retained,
}: ContentElementProps) {
  const { direction, handleOnly, container, dismissHandlers, drag, open, overlayRef, modal, dismissible, sideways } =
    useDrawerContext('Content');
  const parents = React.useContext(ParentsContext);
  // Effects follow the element in state, since it can be replaced, as with `asChild`.
  const [contentElement, setContentElement] = React.useState<HTMLDivElement | null>(null);
  // Stable, so a callback ref isn't detached and reattached on every render. Vaul's come before UI
  // SDK's, which starts the opening animation as it binds.
  const ownRef = React.useMemo(
    () =>
      composeRefs<HTMLDivElement>(
        forwardedRef,
        contentRef,
        setContentElement,
        trackContent,
        sideways ? undefined : springContent,
      ),
    [forwardedRef, contentRef, trackContent, sideways],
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

  React.useEffect(retainDragGate, []);
  useHandleOnly(contentElement, handleOnly);
  useDismissCallbacks(contentElement, open, dismissHandlers);
  useDragCallbacks(contentElement, drag, !!drag.current.onDrag || !!drag.current.onRelease);

  // Inside a shadow root, the drawer needs Vaul's and UI SDK's styles copied in first.
  useIsomorphicLayoutEffect(() => {
    const root = contentElement?.getRootNode();
    if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) adoptDrawerStyles(root);
  }, [contentElement]);

  // Framed before insets are measured, so a percentage inset resolves against the container.
  useIsomorphicLayoutEffect(() => {
    const box = boxOf(container);
    if (!(box instanceof HTMLElement) || !contentElement) return;
    const framesContent = wantsContainerBox(contentElement);
    return frameToContainer(box, () => {
      const overlay = overlayRef.current;
      return [
        framesContent ? viewportOf(contentElement) ?? contentElement.parentElement : null,
        overlay && (overlay.hasAttribute('data-vaul-framed') || wantsContainerBox(overlay)) ? overlay : null,
      ];
    });
  }, [container, contentElement, overlayRef]);

  // Only the front drawer should drive the stack. Between its entrance spring and its scroll
  // timeline, an older drawer's timeline can otherwise win for one frame.
  useIsomorphicLayoutEffect(() => {
    if (!open || parents.length < 2) return;
    const restore: Array<() => void> = [];
    for (const { current } of parents.slice(1)) {
      if (!current) continue;
      for (const animation of current.getAnimations?.() ?? []) {
        const source = (animation.timeline as { source?: Element } | null)?.source;
        if (!source || !parents.some((parent) => parent.current?.parentElement === source)) continue;
        const effect = animation.effect as KeyframeEffect | null;
        if (effect?.target !== current || effect.getKeyframes()[0]?.['--drawer-stack'] === undefined) continue;
        // Detaching a live scroll timeline's target can crash WebKit when
        // another sheet starts animating the same ancestor.
        const frames = effect.getKeyframes();
        effect.setKeyframes([]);
        restore.push(() => effect.setKeyframes(frames));
      }
    }
    return () => restore.forEach((reset) => reset());
  }, [open, parents]);

  // Snap points and cancelled swipes don't run the close effect. Check
  // once when the SDK drops data-dragging, before the next paint.
  useIsomorphicLayoutEffect(() => {
    if (!contentElement || !open) return;
    const observer = new MutationObserver(() => {
      if (contentElement.dataset.driver !== 'pointer' || contentElement.hasAttribute('data-dragging')) return;
      alignRelease(contentElement, overlayRef.current, contentElement.getAnimations(), parents, 'settle');
    });
    observer.observe(contentElement, { attributes: true, attributeFilter: ['data-dragging'] });
    return () => observer.disconnect();
  }, [open, contentElement, overlayRef, parents]);

  // Runs before UI SDK hears of the close, which happens in the root's own layout effect.
  useIsomorphicLayoutEffect(() => {
    if (!sheet || open) return;
    holdExit(sheet, overlayRef.current, parents, drag.current.swipeExit);
    drag.current.swipeExit = undefined;
    // The drawers below step forward again. UI SDK does this itself, except when native scrolling
    // swiped the drawer away: its scroll drives them there, and once it's gone they'd jump back.
    parents.forEach(({ current }, depth) => current?.style.setProperty('--drawer-stack', String(depth)));
  }, [sheet, open, parents, drag, overlayRef]);

  // In a layout effect, so it's cleaned up as the exit starts.
  useIsomorphicLayoutEffect(() => {
    if (contentElement && open) return followKeyboard(contentElement, direction, modal === true);
  }, [contentElement, open, direction, modal]);

  useIsomorphicLayoutEffect(() => {
    if (contentElement) return capHeight(contentElement, direction);
  }, [contentElement, direction]);

  useIsomorphicLayoutEffect(() => {
    if (!contentElement || !open || contentElement.dataset.driver !== 'scroll-snap') return;
    return nativeScroll.use((native) => {
      const stops = [
        native.guardOutsideDrag(contentElement),
        native.endAtOpen(contentElement),
        // Explicitly non-dismissible drawers keep the browser's elastic overscroll; see style.css.
        dismissible ? native.stretchPastOpen(contentElement) : null,
        native.catchInPlace(contentElement),
        dismissible ? native.closeOutOfSight(contentElement) : null,
      ];
      return () => stops.forEach((stop) => stop?.());
    });
  }, [contentElement, open, direction, dismissible, drag]);

  // Its viewport stays until the exit is over. A swipe that starts on it would scroll the drawer
  // below out of sight without that drawer hearing of a finger, and so without closing it.
  useIsomorphicLayoutEffect(() => {
    if (!contentElement || open || contentElement.dataset.driver !== 'scroll-snap') return;
    const host = viewportOf(contentElement);
    if (!host) return;
    host.style.pointerEvents = 'none';
    return () => {
      host.style.pointerEvents = 'auto';
    };
  }, [contentElement, open]);

  const inlineStyleRef = React.useRef(inlineStyle);
  inlineStyleRef.current = inlineStyle;
  // Only a retained drawer needs measuring again when reopened. Recreating the
  // measurement clone at release forces layout on the first frame of the exit.
  const retainedOpen = retained && open;
  // A floating drawer keeps its offsets from the screen's edges, as in v1.
  useIsomorphicLayoutEffect(() => {
    if (!contentElement) return;
    let restore = keepInsets(contentElement, direction, inlineStyleRef.current);
    if (!restore) return;
    // Measured again on resize, for responsive offsets like `md:right-8`.
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      if (contentElement.parentElement?.hasAttribute('data-vaul-keyboard-frame')) return;
      frame = requestAnimationFrame(() => {
        restore?.();
        restore = keepInsets(contentElement, direction, inlineStyleRef.current);
      });
    };
    window.addEventListener('resize', onResize);
    // And when a container resizes, for percentages of it.
    const box = boxOf(container);
    const observer =
      box instanceof HTMLElement && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    if (box instanceof HTMLElement) observer?.observe(box);
    return () => {
      window.removeEventListener('resize', onResize);
      observer?.disconnect();
      cancelAnimationFrame(frame);
      restore?.();
    };
  }, [contentElement, direction, retainedOpen, container]);

  // How much smaller a drawer gets per drawer stacked above it, as in v1. The app's own style wins.
  const crossSize = useWindowDimension(direction === 'left' || direction === 'right' ? 'height' : 'width');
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

function holdExit(
  content: HTMLElement,
  overlay: HTMLElement | null,
  parents: React.ContextType<typeof ParentsContext>,
  swipe?: DragCallbacks['swipeExit'],
) {
  const animations = content.getAnimations?.() ?? [];
  if (swipe && alignRelease(content, overlay, animations, parents, swipe)) return;
  if (!swipe) expectExit(content);
  captureInterruptedEntry(content, animations);
  // Native exits may already be running when UI SDK starts waiting for animations.
  const left = animations.map(({ effect, playState }) => {
    const timing = effect?.getComputedTiming();
    const end = Number(timing?.endTime);
    return playState === 'running' && Number.isFinite(end) ? end - Number(timing?.localTime ?? 0) : 0;
  });
  const duration = Math.max(0, ...left);
  if (duration > 0) content.animate(null, { duration });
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
