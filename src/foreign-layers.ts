import { bindPersistentLayer } from '@ui-sdk/core';

/**
 * Drawers live in the browser's top layer, above everything with a z-index. Popups from other
 * libraries that portal to `document.body`, like a Radix or shadcn Select, Popover, Combobox or
 * AlertDialog opened from inside a drawer, would render underneath it, and a modal drawer would
 * treat presses on them as outside presses.
 *
 * So while a drawer is open, an element added straight to `<body>` right after someone pressed,
 * typed or focused inside a drawer (or inside a popup already lifted this way) is treated as that
 * drawer's popup. It's moved into the top layer above the drawer and bound as a UI SDK persistent
 * layer, which keeps it usable, keeps presses in it from dismissing the drawer, and raises it
 * above popups that open after it. Anything else added to `<body>` stays under the modal drawer.
 *
 * Lifted elements are put back, attributes and all, when they leave the page or when the last
 * drawer closes.
 */

const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'TITLE']);
const ELEVATED = 'data-vaul-elevated';
/** How long after an interaction inside a drawer a new body element still counts as its popup. */
const OWNERSHIP_WINDOW = 1000;
const INTERACTIONS = ['pointerdown', 'keydown', 'focusin'] as const;

let openDrawers = 0;
let observer: MutationObserver | null = null;
let lastInteractionInside = -Infinity;
const releases = new Map<HTMLElement, () => void>();

function onInteraction(event: Event) {
  const target = event.target;
  if (target instanceof Element && target.closest(`[data-vaul-drawer], [${ELEVATED}]`)) {
    lastInteractionInside = performance.now();
  }
}

function shouldElevate(node: Node): node is HTMLElement {
  if (!(node instanceof HTMLElement)) return false;
  if (performance.now() - lastInteractionInside > OWNERSHIP_WINDOW) return false;
  if (SKIPPED_TAGS.has(node.tagName)) return false;
  // Custom elements are browser extensions, dev tools and widgets with their own layering.
  if (node.tagName.includes('-')) return false;
  // Already a top-layer element, like UI SDK's own popups and drawers.
  if (node.hasAttribute('popover') || node instanceof HTMLDialogElement) return false;
  if (node.hasAttribute('data-vaul-no-elevate')) return false;
  return true;
}

function elevate(el: HTMLElement) {
  if (releases.has(el) || typeof el.showPopover !== 'function') return;
  el.setAttribute('popover', 'manual');
  el.setAttribute(ELEVATED, '');
  try {
    el.showPopover();
  } catch {
    el.removeAttribute('popover');
    el.removeAttribute(ELEVATED);
    return;
  }
  releases.set(el, bindPersistentLayer(el));
}

function release(el: HTMLElement) {
  const unbind = releases.get(el);
  if (!unbind) return;
  releases.delete(el);
  unbind();
  try {
    if (el.matches(':popover-open')) el.hidePopover();
  } catch {
    // Already hidden, or detached.
  }
  el.removeAttribute('popover');
  el.removeAttribute(ELEVATED);
}

function onMutations(records: MutationRecord[]) {
  for (const record of records) {
    record.removedNodes.forEach((node) => node instanceof HTMLElement && release(node));
    if (openDrawers > 0) {
      record.addedNodes.forEach((node) => shouldElevate(node) && elevate(node));
    }
  }
}

function start() {
  observer = new MutationObserver(onMutations);
  observer.observe(document.body, { childList: true });
  INTERACTIONS.forEach((type) => window.addEventListener(type, onInteraction, { capture: true, passive: true }));
}

function stop() {
  observer?.disconnect();
  observer = null;
  INTERACTIONS.forEach((type) => window.removeEventListener(type, onInteraction, true));
  Array.from(releases.keys()).forEach(release);
  lastInteractionInside = -Infinity;
}

/** Lifts a drawer's body-level popups above it while at least one drawer is open. */
export function retainForeignLayers() {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return () => {};
  }
  if (openDrawers++ === 0) start();
  let done = false;
  return () => {
    if (done) return;
    done = true;
    if (--openDrawers === 0) stop();
  };
}
