import {
  createDrawer,
  type DialogProps,
  type DrawerInstance,
  type DrawerDismissAttemptDetails,
  type OpenChangeDetails,
  type SnapPoint,
  type SnapPointChangeDetails,
} from '@vaul/core';
import { OptionsElement, boolean, snapPoint, snapPoints } from './options.js';

// The native portal and content may be moved out of their original DOM tree.
// Give their descendants the same context as the root, including nested drawers.
export const owners = new WeakMap<Node, DrawerInstance>();

export function findOwner(element: HTMLElement) {
  let node: Node | null = element.parentNode;
  while (node) {
    const owner = owners.get(node);
    if (owner) return owner;
    node = node instanceof ShadowRoot ? node.host : node.parentNode;
  }
}

interface DrawerEvents {
  'vaul-open-change': { open: boolean; details: OpenChangeDetails };
  'vaul-snap-point-change': { snapPoint: SnapPoint; details: SnapPointChangeDetails };
  'vaul-close': undefined;
  'vaul-animation-end': { open: boolean };
  'vaul-dismiss-attempt': DrawerDismissAttemptDetails;
}

type DrawerEventMap = { [K in keyof DrawerEvents]: CustomEvent<DrawerEvents[K]> };

declare global {
  interface HTMLElementEventMap extends DrawerEventMap {}
}

export interface Root extends DialogProps {}
export class Root extends OptionsElement<DialogProps> {
  static properties = {
    open: boolean,
    defaultOpen: boolean,
    direction: String,
    dismissible: boolean,
    modal: (value: string) => (value === 'trap-focus' ? value : boolean(value)),
    snapPoints,
    activeSnapPoint: snapPoint,
    fadeFromIndex: Number,
    snapToSequentialPoint: boolean,
    handleOnly: boolean,
    shouldScaleBackground: boolean,
    setBackgroundColorOnScale: boolean,
    autoFocus: boolean,
    driver: String,
    modalAbove: snapPoint,
    closeOnOutsidePress: boolean,
    themeColor: boolean,
    preventEdgeSwipe: boolean,
    expandOnScroll: boolean,
    debug: boolean,
    nested: boolean,
    closeThreshold: Number,
    scrollLockTimeout: Number,
    fixed: boolean,
    repositionInputs: boolean,
    noBodyStyles: boolean,
    disablePreventScroll: boolean,
    preventScrollRestoration: boolean,
    onOpenChange: null,
    onClose: null,
    onAnimationEnd: null,
    setActiveSnapPoint: null,
    container: null,
    onDrag: null,
    onRelease: null,
    physics: null,
    onSnapPointChange: null,
    onDismissAttempt: null,
    controller: null,
    persistentElements: null,
  } satisfies Record<keyof DialogProps, unknown>;

  private parent?: DrawerInstance;
  private instance?: DrawerInstance;

  get state() {
    return this.instance?.state;
  }

  connectedCallback() {
    if (!this.isConnected) return;
    super.connectedCallback();
    const parent = findOwner(this);
    if (this.instance && this.parent === parent) return;
    this.dispose();
    this.parent = parent;
    this.instance = createDrawer(this.props(), parent);
    owners.set(this, this.instance);
  }

  protected dispose() {
    owners.delete(this);
    const instance = this.instance;
    this.instance = undefined;
    this.parent = undefined;
    instance?.destroy();
  }

  protected update() {
    this.instance?.update(this.props());
  }

  private props(): DialogProps {
    const options = this.options;
    return {
      ...options,
      onOpenChange: (open, details) => {
        if (!this.emit('vaul-open-change', { open, details }, true)) details.cancel();
        options.onOpenChange?.(open, details);
      },
      onSnapPointChange: (snapPoint, details) => {
        if (!this.emit('vaul-snap-point-change', { snapPoint, details }, true)) details.cancel();
        options.onSnapPointChange?.(snapPoint, details);
      },
      onClose: () => {
        this.emit('vaul-close', undefined);
        options.onClose?.();
      },
      onAnimationEnd: (open) => {
        this.emit('vaul-animation-end', { open });
        options.onAnimationEnd?.(open);
      },
      onDismissAttempt: (details) => {
        this.emit('vaul-dismiss-attempt', details);
        options.onDismissAttempt?.(details);
      },
    };
  }

  private emit<K extends keyof DrawerEvents>(type: K, detail: DrawerEvents[K], cancelable = false) {
    return this.dispatchEvent(new CustomEvent(type, { detail, cancelable, bubbles: true, composed: true }));
  }
}

export class NestedRoot extends Root {}
