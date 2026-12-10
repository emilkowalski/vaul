/** What an event happened on, inside shadow roots too, where window listeners see only the host. */
export function originalTarget(event: Event) {
  return event.composedPath?.()[0] ?? event.target;
}
