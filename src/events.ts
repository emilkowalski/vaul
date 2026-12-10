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
