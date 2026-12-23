import type { Binding, DrawerInstance, PartName, PartProps } from '@vaul/core';
import { OptionsElement, boolean } from './options.js';
import { findOwner, owners } from './root.js';

const nativeAttributes = ['class', 'aria-label', 'aria-labelledby', 'title'];

function button() {
  const element = document.createElement('button');
  element.type = 'button';
  return element;
}

abstract class Part<P extends PartName, E extends HTMLElement> extends OptionsElement<PartProps[P]> {
  static get observedAttributes() {
    return [...super.observedAttributes, ...nativeAttributes];
  }

  private readonly frame?: HTMLDivElement;
  private owner?: DrawerInstance;
  private binding?: Binding<P>;
  private unsubscribe?: () => void;
  private observer = new MutationObserver((changes) => {
    // textContent/replaceChildren on the custom element can remove the native node.
    const anchor = this.frame ?? this.native;
    if (!anchor.parentNode && changes.some((change) => Array.from(change.removedNodes).includes(anchor))) {
      this.childrenTarget.replaceChildren();
    }
    this.adoptChildren();
  });

  constructor(private name: P, protected native: E) {
    super();
    // Keep the viewport and portal marker together when an HTML renderer
    // replaces the host's children. Core restores nodes relative to this frame.
    if (name === 'portal' || name === 'content') {
      this.frame = document.createElement('div');
      this.frame.style.display = 'contents';
      this.frame.append(native);
    }
  }

  /** The native button, heading, paragraph or div bound by Vaul. */
  get element(): E {
    return this.native;
  }

  protected get childrenTarget(): HTMLElement {
    return this.native;
  }

  attributeChangedCallback(name: string, previous: string | null, value: string | null) {
    if (nativeAttributes.includes(name)) {
      if (value === null) this.native.removeAttribute(name);
      else this.native.setAttribute(name, value);
      return;
    }
    super.attributeChangedCallback(name, previous, value);
  }

  connectedCallback() {
    if (!this.isConnected) return;
    super.connectedCallback();
    const owner = findOwner(this);
    if (this.owner === owner && this.binding) return;
    this.dispose();
    this.owner = owner;
    if (owner) owners.set(this.native, owner);
    this.adoptChildren();
    // HTML parsing and incremental renderers may append children after connection.
    this.observer.observe(this, { childList: true });
    if (owner) this.unsubscribe = this.connect(owner);
  }

  click() {
    this.native.click();
  }

  focus(options?: FocusOptions) {
    this.native.focus(options);
  }

  private adoptChildren() {
    const anchor = this.frame ?? this.native;
    if (!anchor.parentNode) this.append(anchor);
    for (const child of Array.from(this.childNodes)) {
      if (child !== anchor) this.childrenTarget.append(child);
    }
  }

  protected connect(owner: DrawerInstance): (() => void) | undefined {
    this.binding = owner.bind(this.name, this.native, this.options);
    return undefined;
  }

  protected replaceNative(next: E, owner: DrawerInstance) {
    this.binding?.destroy();
    for (const { name, value } of Array.from(this.native.attributes)) {
      if (name !== 'type') next.setAttribute(name, value);
    }
    owners.delete(this.native);
    owners.set(next, owner);
    this.native.replaceWith(next);
    this.native = next;
  }

  protected update() {
    this.binding?.update(this.options);
  }

  protected dispose() {
    this.observer.disconnect();
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    owners.delete(this.native);
    const binding = this.binding;
    this.binding = undefined;
    this.owner = undefined;
    binding?.destroy();
  }
}

export type TriggerProps = PartProps['trigger'];
export interface Trigger extends TriggerProps {}
export class Trigger extends Part<'trigger', HTMLButtonElement> {
  static properties = { disabled: boolean, focusableWhenDisabled: boolean, payload: null, shortcut: String };
  constructor() {
    super('trigger', button());
  }
}

export type PortalProps = PartProps['portal'];
export interface Portal extends PortalProps {}
export class Portal extends Part<'portal', HTMLDivElement> {
  static properties = { container: null, forceMount: boolean };
  constructor() {
    super('portal', document.createElement('div'));
    this.element.style.display = 'contents';
  }
}

export type OverlayProps = PartProps['overlay'];
export interface Overlay extends OverlayProps {}
export class Overlay extends Part<'overlay', HTMLDivElement> {
  static properties = { forceMount: boolean };
  constructor() {
    super('overlay', document.createElement('div'));
    this.element.hidden = true;
  }
}

export type ContentProps = PartProps['content'];
export interface Content extends ContentProps {}
export class Content extends Part<'content', HTMLDivElement> {
  static properties = {
    forceMount: boolean,
    keepMounted: boolean,
    initialFocus: String,
    finalFocus: String,
    onOpenAutoFocus: null,
    onCloseAutoFocus: null,
    onEscapeKeyDown: null,
    onPointerDownOutside: null,
    onFocusOutside: null,
    onInteractOutside: null,
  };
  constructor() {
    super('content', document.createElement('div'));
    this.element.hidden = true;
  }
}

export type TitleProps = PartProps['title'];
export class Title extends Part<'title', HTMLHeadingElement> {
  constructor() {
    super('title', document.createElement('h2'));
  }
}

export type DescriptionProps = PartProps['description'];
export class Description extends Part<'description', HTMLParagraphElement> {
  constructor() {
    super('description', document.createElement('p'));
  }
}

export type CloseProps = PartProps['close'];
export interface Close extends CloseProps {}
export class Close extends Part<'close', HTMLButtonElement> {
  static properties = { value: String, action: null };
  constructor() {
    super('close', button());
  }
}

export type HandleProps = PartProps['handle'];
export interface Handle extends HandleProps {}
export class Handle extends Part<'handle', HTMLDivElement | HTMLButtonElement> {
  static properties = { preventCycle: boolean };
  private hitArea = document.createElement('span');

  constructor() {
    super('handle', document.createElement('div'));
    this.hitArea.dataset.vaulHandleHitarea = '';
    this.hitArea.setAttribute('aria-hidden', 'true');
    this.native.append(this.hitArea);
  }

  protected get childrenTarget() {
    return this.hitArea;
  }

  protected connect(owner: DrawerInstance) {
    let previous: boolean | undefined;
    return owner.subscribe(({ resizable }) => {
      if (previous === resizable) return;
      previous = resizable;
      if (resizable !== (this.native.localName === 'button')) {
        const next = resizable ? button() : document.createElement('div');
        next.append(this.hitArea);
        this.replaceNative(next, owner);
      }
      super.connect(owner);
    });
  }
}
