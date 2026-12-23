import { alignRelease, expectExit } from './spring-keyframes';
import type { DragCallbacks } from './drag-core';

type ElementRef = { current: HTMLElement | null };

// Only the front drawer should drive the stack. Between its entrance spring and its scroll
// timeline, an older drawer's timeline can otherwise win for one frame.
export function holdParentStack(parents: ElementRef[]) {
  if (parents.length < 2) return;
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
}

export function followSettle(contentElement: HTMLElement, overlayRef: ElementRef, parents: ElementRef[]) {
  const observer = new MutationObserver(() => {
    if (contentElement.dataset.driver !== 'pointer' || contentElement.hasAttribute('data-dragging')) return;
    alignRelease(contentElement, overlayRef.current, parents, 'settle');
  });
  observer.observe(contentElement, { attributes: true, attributeFilter: ['data-dragging'] });
  return () => observer.disconnect();
}

export function startExit(
  sheet: HTMLElement,
  overlayRef: ElementRef,
  parents: ElementRef[],
  drag: { current: DragCallbacks },
  customPhysics: boolean,
) {
  if (drag.current.swipeExit) alignRelease(sheet, overlayRef.current, parents, drag.current.swipeExit);
  else expectExit(sheet, overlayRef.current, parents, customPhysics);
  drag.current.swipeExit = undefined;
  // The drawers below step forward again. UI SDK does this itself, except when native scrolling
  // swiped the drawer away: its scroll drives them there, and once it's gone they'd jump back.
  parents.forEach(({ current }, depth) => current?.style.setProperty('--drawer-stack', String(depth)));
}
