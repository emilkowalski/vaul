import { deepActiveElement, eventGroup, originalTarget, snapshotStyles, viewportOf } from './dom';
import { keyboard } from './lazy';
import type { DrawerDirection } from './core-types';

const KEYBOARDLESS =
  /^(button|checkbox|color|date|datetime-local|file|hidden|image|month|radio|range|reset|submit|time|week)$/;

export function isField(node: unknown): node is HTMLElement {
  if (!(node instanceof HTMLElement) || node.inputMode === 'none') return false;
  if ((node as HTMLInputElement).readOnly) return false;
  return (
    node.isContentEditable ||
    node.tagName === 'TEXTAREA' ||
    (node.tagName === 'INPUT' && !KEYBOARDLESS.test((node as HTMLInputElement).type))
  );
}

/**
 * Chrome calls the visual viewport's listeners in the order they were added, capturing or not, so
 * getting ahead of UI SDK's takes being there before any drawer is.
 */
const silencers = new Set<() => void>();
if (typeof window !== 'undefined') {
  const silenceAll = () => silencers.forEach((silence) => silence());
  window.visualViewport?.addEventListener('resize', silenceAll);
  window.visualViewport?.addEventListener('scroll', silenceAll);
}

/** What drawers still have to put back once their exit is over. */
const leaving = new WeakMap<HTMLElement, () => void>();

/**
 * The SDK may try to scroll a field as soon as it receives focus. Keep that
 * guard synchronous, even when the keyboard chunk is still in flight.
 * A sheet without fields needs neither viewport tracking nor layout observers.
 */
export function watchFields(content: HTMLElement, direction: DrawerDirection, modal: boolean) {
  const doc = content.ownerDocument;
  const view = doc.defaultView;
  if (!view?.visualViewport) return;

  leaving.get(content)?.();
  const owns = (field: Element) => {
    for (let node: Node | null = field; node; node = node instanceof ShadowRoot ? node.host : node.parentNode) {
      if (node === content) return true;
      // A field in a drawer inside this one is that drawer's.
      if (node instanceof Element && node.hasAttribute('data-vaul-drawer')) return false;
    }
    return false;
  };

  const focused = () => {
    const active = deepActiveElement(doc);
    return isField(active) && owns(active) ? active : null;
  };

  /** Keeps UI SDK from scrolling to the field as well, to somewhere slightly else. */
  function silence() {
    const field = focused();
    if (!field) return;
    const areas: HTMLElement[] = [];
    for (let node: HTMLElement | null = field; node; node = node === content ? null : node.parentElement) {
      if (Object.prototype.hasOwnProperty.call(node, 'scrollBy')) continue;
      node.scrollBy = () => {};
      areas.push(node);
    }
    if (!areas.length) return;
    let tries = 20;
    const release = () => {
      // In a drawer that's on the move, it waits for that to end.
      const moving = content
        .getAnimations?.()
        .some(({ playState, timeline }) => playState === 'running' && timeline === doc.timeline);
      if (moving && tries--) view!.setTimeout(release, 80);
      else
        view!.setTimeout(
          () => areas.forEach((area) => delete (area as Partial<HTMLElement>).scrollBy),
          tries < 20 ? 80 : 0,
        );
    };
    release();
  }

  let detach: (() => void) | undefined;
  const attach = () => {
    detach ??= keyboard.use(({ followKeyboard }) =>
      followKeyboard(content, direction, modal, { focused, owns, silence, leaving }),
    );
  };
  // A field may be added later or live inside a shadow root.
  const prepare = (event: Event) => {
    const target = originalTarget(event);
    if (isField(target) || (target instanceof Element && target.closest('label'))) attach();
  };
  const focus = () => {
    if (!focused()) return;
    silence();
    attach();
  };
  silencers.add(silence);
  const { on, abort } = eventGroup(view);
  on(content, 'focusin', focus, { capture: true });
  on(content, 'pointerdown', prepare, { capture: true });
  if (content.querySelector('input, textarea, [contenteditable]') || focused()) attach();
  return () => {
    abort();
    silencers.delete(silence);
    detach?.();
  };
}

/** Caps a drawer taller than the screen, like one sized in `vh` in Safari, whose top would be out of reach. */
export function capHeight(content: HTMLElement, direction: DrawerDirection) {
  if (direction !== 'bottom' && direction !== 'top') return () => {};
  const restores: (() => void)[] = [];
  const override = (property: string, value: string) => {
    const { style } = content;
    if (style.getPropertyValue(property) === value) return;
    const reset = snapshotStyles(content, [property]);
    style.setProperty(property, value);
    restores.push(() => {
      if (style.getPropertyValue(property) === value && !style.getPropertyPriority(property)) reset();
    });
  };
  const restore = () => {
    while (restores.length) restores.pop()!();
  };
  const fit = () => {
    const host = viewportOf(content);
    if (!host) return;
    // The scroll-snap driver's host reaches below the screen by its padding.
    let available = host.clientHeight - (parseFloat(getComputedStyle(host).paddingBottom) || 0);
    if (!available || content.offsetHeight <= available + 1) return;
    const style = getComputedStyle(content);
    if (style.boxSizing === 'content-box') {
      for (const part of ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'] as const) {
        available -= parseFloat(style[part]) || 0;
      }
    }
    override('max-height', `${available}px`);
    if (parseFloat(style.minHeight) > available) override('min-height', `${available}px`);
    const scrolls = getComputedStyle(content).overflowY !== 'visible';
    if (!scrolls && content.scrollHeight > content.clientHeight + 1) override('overflow-y', 'auto');
  };
  const refit = () => {
    if (content.parentElement?.hasAttribute('data-vaul-keyboard-frame')) return;
    restore();
    fit();
  };
  fit();
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
  observer?.observe(content);
  window.addEventListener('resize', refit);
  return () => {
    observer?.disconnect();
    window.removeEventListener('resize', refit);
    restore();
  };
}
