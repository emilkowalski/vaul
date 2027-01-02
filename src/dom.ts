/** DOM lookups that several parts of Vaul make. */

/** The full-screen element UI SDK places a drawer in. With the scroll-snap driver, it's what scrolls. */
export const viewportOf = (el: Element) => el.closest<HTMLElement>('[data-slot="drawer-viewport"]');

/** The element whose box a `container` stands for: a shadow root's is its host's. */
export const boxOf = (container: Element | DocumentFragment | null | undefined) =>
  typeof ShadowRoot !== 'undefined' && container instanceof ShadowRoot ? container.host : container;

/** iPhone, iPod and iPad, including iPads that ask for desktop sites. */
export const isIOS = () =>
  /iP(hone|ad|od)/.test(navigator.platform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/** What an event happened on, inside shadow roots too, where window listeners see only the host. */
export function originalTarget(event: Event) {
  return event.composedPath?.()[0] ?? event.target;
}

/**
 * The nearest element on an event's path that matches `selector`. Unlike `closest()`, this
 * crosses shadow roots, like a web component used inside a drawer.
 */
export function closestInPath(event: Event, selector: string) {
  const path = event.composedPath?.() ?? [event.target];
  for (const node of path) {
    if (node instanceof Element && node.matches(selector)) return node;
  }
  return null;
}

/** The focused element, looking inside shadow roots. */
export function deepActiveElement(doc: Document = document) {
  let active = doc.activeElement;
  while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
  return active;
}

/** Whether `node` is inside `root`, counting what's inside the shadow roots of its elements. */
export function containsDeep(root: Node | null, node: Node | null) {
  for (let current = node; root && current; ) {
    if (root.contains(current)) return true;
    const owner = current.getRootNode();
    current = owner instanceof ShadowRoot ? owner.host : null;
  }
  return false;
}

/** Restore inline properties, including !important, without replacing unrelated styles. */
export function snapshotStyles({ style }: HTMLElement, properties: string[]) {
  const saved = properties.map((key) => [key, style.getPropertyValue(key), style.getPropertyPriority(key)] as const);
  return () => saved.forEach(([key, value, priority]) => style.setProperty(key, value, priority));
}

/** Dispatch from the actual element so compatibility callbacks see it as event.target. */
export function dispatchOn<E extends Event>(target: EventTarget | null, event: E, handler: (event: E) => void) {
  if (target) {
    const listener = handler as EventListener;
    target.addEventListener(event.type, listener, { once: true });
    target.dispatchEvent(event);
    target.removeEventListener(event.type, listener);
  } else handler(event);
  return event.defaultPrevented;
}

/** Passive by default so a drawer never delays native scrolling just to
 * observe the gesture. One signal releases all listeners for this effect. */
export function eventGroup(view: Window & typeof globalThis) {
  const controller = new view.AbortController();
  function on<K extends keyof GlobalEventHandlersEventMap>(
    target: EventTarget | null,
    type: K,
    listener: (event: GlobalEventHandlersEventMap[K]) => void,
    options?: AddEventListenerOptions,
  ) {
    target?.addEventListener(type, listener as EventListener, { passive: true, ...options, signal: controller.signal });
  }
  return { on, abort: () => controller.abort() };
}

/** A marker after the spacer holds a caught spring. It's never a stop to snap to. */
export function closedAndStops(host: HTMLElement) {
  const markers: HTMLElement[] = [];
  for (const el of Array.from(host.children)) {
    if (!(el instanceof HTMLElement) || el.getAttribute('aria-hidden') !== 'true') continue;
    if (el.style.scrollSnapAlign === 'none') break;
    markers.push(el);
  }
  return markers;
}
export const snapMarkers = (host: HTMLElement) => closedAndStops(host).slice(1);
