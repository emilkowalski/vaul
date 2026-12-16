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
import {
  alignRelease,
  captureInterruptedEntry,
  expectExit,
  mixTranslate,
  retainSpringKeyframes,
} from './spring-keyframes';
import { catchInPlace, closeOutOfSight, endAtOpen, guardOutsideDrag, stretchPastOpen } from './swipe-away';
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

export const Content = React.forwardRef<HTMLDivElement, ContentProps>(function Content(
  {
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
    ...props
  },
  ref,
) {
  const {
    direction,
    snapPoints,
    handleOnly,
    autoFocus,
    container,
    dismissHandlers,
    drag,
    open,
    overlayRef,
    modal,
    dismissible,
    sideways,
  } = useDrawerContext('Content');
  const portal = React.useContext(PortalContext);
  const contentRef = React.useRef<HTMLDivElement>(null);
  // The element comes and goes as the drawer opens and closes, so effects follow it in state.
  const [contentElement, setContentElement] = React.useState<HTMLDivElement | null>(null);
  // Stable, so a callback ref isn't detached and reattached on every render.
  const composedRef = React.useMemo(
    () => composeRefs<HTMLDivElement>(ref, contentRef, setContentElement, sideways ? undefined : springContent),
    [ref, sideways],
  );
  // A side drawer still lays out in screen coordinates. Give the SDK a
  // sheet whose local height is the drawer's physical width, including
  // when responsive styles change that width during rotation.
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
  const crossSize = useWindowDimension(direction === 'left' || direction === 'right' ? 'height' : 'width');
  const { element, children: content } = asChildProps(asChild, children as React.ReactNode);

  Object.assign(dismissHandlers.current, { onEscapeKeyDown, onPointerDownOutside, onFocusOutside, onInteractOutside });

  React.useEffect(retainDragGate, []);
  useHandleOnly(contentElement, handleOnly);
  useDismissCallbacks(contentElement, open, dismissHandlers);
  useDragCallbacks(contentElement, drag, !!drag.current.onDrag || !!drag.current.onRelease);

  // Inside a shadow root, the drawer needs Vaul's and UI SDK's styles copied in first.
  useIsomorphicLayoutEffect(() => {
    const root = contentElement?.getRootNode();
    if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) adoptDrawerStyles(root);
  }, [contentElement]);

  useIsomorphicLayoutEffect(() => {
    // Framed before insets are measured, so a percentage inset resolves against the container.
    // A shadow root's box is its host's.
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

  const parents = React.useContext(ParentsContext);
  // Stack animations and native scroll timelines belong to the SDK sheet.
  // On iOS the visible side panel is a descendant of that sheet.
  const axisRef = React.useRef<HTMLDivElement>(null);
  const axisSpringRef = React.useMemo(() => composeRefs<HTMLDivElement>(axisRef, springContent), []);
  const ancestry = React.useMemo(() => [sideways ? axisRef : contentRef, ...parents], [sideways, parents]);

  // Only the front drawer should drive the stack. Between its entrance spring
  // and its scroll timeline, an older timeline can otherwise win for one frame.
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
    if (contentElement && open && contentElement.dataset.driver === 'scroll-snap') {
      const stops = [
        guardOutsideDrag(contentElement),
        endAtOpen(contentElement),
        // Explicitly non-dismissible drawers keep the browser's elastic overscroll; see style.css.
        dismissible ? stretchPastOpen(contentElement) : null,
        catchInPlace(contentElement),
        dismissible ? closeOutOfSight(contentElement) : null,
      ];
      return () => stops.forEach((stop) => stop?.());
    }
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

  const inlineStyle = React.useRef(style);
  inlineStyle.current = style;

  const staysMounted = keepMounted ?? (!!forceMount || portal.forceMount);
  // Only a retained drawer needs measuring again when reopened. Recreating the
  // measurement clone at release forces layout on the first frame of the exit.
  const retainedOpen = staysMounted && open;
  // A floating drawer keeps its offsets from the screen's edges, as in v1.
  useIsomorphicLayoutEffect(() => {
    if (!contentElement) return;
    let restore = keepInsets(contentElement, direction, inlineStyle.current);
    if (!restore) return;
    // Measured again on resize, for responsive offsets like `md:right-8`.
    let frame = 0;
    const onResize = () => {
      cancelAnimationFrame(frame);
      if (contentElement.parentElement?.hasAttribute('data-vaul-keyboard-frame')) return;
      frame = requestAnimationFrame(() => {
        restore?.();
        restore = keepInsets(contentElement, direction, inlineStyle.current);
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

  const { initialFocus: resolvedInitialFocus, finalFocus: resolvedFinalFocus } = useFocus({
    content: contentRef,
    element: contentElement,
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
      ref={sideways ? axisSpringRef : composedRef}
      style={(state: DrawerContentState) => ({
        // How much smaller a drawer gets per drawer stacked above it, as in v1.
        ...({ '--vaul-nested-scale-step': crossSize ? NESTED_DISPLACEMENT / crossSize : 0 } as React.CSSProperties),
        ...style,
      })}
      container={container}
      keepMounted={staysMounted}
      initialFocus={resolvedInitialFocus}
      finalFocus={resolvedFinalFocus}
      render={
        sideways
          ? (part, state) => (
              <div ref={part.ref} data-vaul-axis={direction}>
                <div data-vaul-upright="">
                  {render({ ...part, ref: composedRef, 'data-driver': 'scroll-snap' }, state)}
                </div>
              </div>
            )
          : render
      }
    >
      <ParentsContext.Provider value={ancestry}>{content}</ParentsContext.Provider>
    </DrawerContent>
  );
});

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
