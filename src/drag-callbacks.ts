import * as React from 'react';
import type { DialogProps } from './types';
import { nativeScroll } from './lazy';

/** What a drag reports to v1's `onDrag` and `onRelease`, read from refs so they stay current. */
export type DragCallbacks = {
  onDrag?: DialogProps['onDrag'];
  onRelease?: DialogProps['onRelease'];
  /** How the close a swipe asked for animates out, until its first frame has passed. */
  swipeExit?: 'default' | 'preserve';
  /** Whether the drawer is open as of the last render, read once a release has settled. */
  open: boolean;
};

/**
 * v1 passed React pointer events from the content to `onDrag` and `onRelease`. These are native
 * events, read through a view that answers `currentTarget` with the content and `nativeEvent` with
 * the event itself, so handlers written for v1 keep working.
 */
export function asContentEvent(event: PointerEvent, content: HTMLElement) {
  return new Proxy(event, {
    get(target, property) {
      if (property === 'currentTarget') return content;
      if (property === 'nativeEvent') return target;
      if (property === 'persist' || property === 'isDefaultPrevented' || property === 'isPropagationStopped') {
        return property === 'persist'
          ? () => {}
          : () => (property === 'isDefaultPrevented' ? target.defaultPrevented : false);
      }
      const value = Reflect.get(target, property, target);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as unknown as React.PointerEvent<HTMLDivElement>;
}

/**
 * v1's `onDrag` and `onRelease`. UI SDK writes `--drawer-progress` on the content every frame of
 * a drag, so the percentage dragged is read from it rather than computed again. The listeners sit
 * on the window because UI SDK prevents the release event, which keeps it from React handlers.
 */
export function useDragCallbacks(content: HTMLElement | null, drag: React.RefObject<DragCallbacks>, enabled: boolean) {
  React.useEffect(() => {
    if (!content || !enabled) return;
    if (content.dataset.driver === 'scroll-snap')
      return nativeScroll.use((native) => native.trackNativeDrag(content, drag));
    let dragging = false;
    let pending: PointerEvent | null = null;
    const painted = new MutationObserver(() => {
      if (!pending) return;
      const event = pending;
      pending = null;
      const progress = parseFloat(content.style.getPropertyValue('--drawer-progress'));
      if (Number.isFinite(progress)) {
        drag.current.onDrag?.(asContentEvent(event, content), Math.min(1, Math.max(0, 1 - progress)));
      }
    });
    const onMove = (event: PointerEvent) => {
      if (!drag.current.onDrag && !drag.current.onRelease) return;
      if (!content.hasAttribute('data-dragging')) return;
      if (drag.current.onDrag) {
        if (!dragging) painted.observe(content, { attributes: true, attributeFilter: ['style'] });
        pending = event;
      }
      dragging = true;
    };
    const onEnd = (event: PointerEvent) => {
      if (!dragging) return;
      dragging = false;
      painted.disconnect();
      pending = null;
      // The drawer decides whether to close in its own release handler, which on touch can run
      // after this one, and the owner of a controlled drawer may refuse. Report what happened once
      // that's settled: a frame later, the open state has re-rendered.
      view.requestAnimationFrame(() =>
        view.setTimeout(() => drag.current.onRelease?.(asContentEvent(event, content), drag.current.open)),
      );
    };

    const view = content.ownerDocument.defaultView ?? window;
    view.addEventListener('pointermove', onMove, { passive: true });
    view.addEventListener('pointerup', onEnd, { passive: true });
    view.addEventListener('pointercancel', onEnd, { passive: true });
    return () => {
      painted.disconnect();
      view.removeEventListener('pointermove', onMove);
      view.removeEventListener('pointerup', onEnd);
      view.removeEventListener('pointercancel', onEnd);
    };
  }, [content, drag, enabled]);
}
