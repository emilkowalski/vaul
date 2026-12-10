import { bindPersistentLayer } from '@ui-sdk/core';

/**
 * Drawers live in the browser's top layer, above everything with a z-index. Popups from other
 * libraries that portal to `document.body`, like a Radix or shadcn Select, Popover, Combobox or
 * AlertDialog opened from inside a drawer, would render underneath it, and a modal drawer would
 * treat presses on them as outside presses.
 *
 * While a drawer is open, an element added straight to `<body>` most likely comes from an
 * interaction inside the drawer, since the page behind it is inert or out of reach. Each one is
 * moved into the top layer above the drawer and bound as a UI SDK persistent layer, which keeps
 * it usable, keeps presses in it from dismissing the drawer, and raises it above popups that
 * open after it.
 */

const SKIPPED_TAGS = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'IFRAME', 'TITLE']);

let openDrawers = 0;
let observer: MutationObserver | null = null;
const releases = new Map<Element, () => void>();

function shouldElevate(node: Node): node is HTMLElement {
  if (!(node instanceof HTMLElement)) return false;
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
  el.setAttribute('data-vaul-elevated', '');
  try {
    el.showPopover();
  } catch {
    el.removeAttribute('popover');
    el.removeAttribute('data-vaul-elevated');
    return;
  }
  releases.set(el, bindPersistentLayer(el));
}

function release(el: Element) {
  releases.get(el)?.();
  releases.delete(el);
}

function onMutations(records: MutationRecord[]) {
  for (const record of records) {
    if (openDrawers > 0) {
      record.addedNodes.forEach((node) => shouldElevate(node) && elevate(node));
    }
    record.removedNodes.forEach((node) => node instanceof Element && release(node));
  }
  stopWhenIdle();
}

// The observer outlives the last drawer while popups it elevated are still on the page, like one
// that is still animating out, so their release isn't missed.
function stopWhenIdle() {
  if (openDrawers > 0 || releases.size > 0) return;
  observer?.disconnect();
  observer = null;
}

/** Elevates body-level portals while at least one drawer is open. */
export function retainForeignLayers() {
  if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
    return () => {};
  }
  openDrawers++;
  if (!observer) {
    observer = new MutationObserver(onMutations);
    observer.observe(document.body, { childList: true });
  }
  let done = false;
  return () => {
    if (done) return;
    done = true;
    openDrawers--;
    Array.from(releases.keys()).forEach((el) => {
      if (!el.isConnected) release(el);
    });
    stopWhenIdle();
  };
}
