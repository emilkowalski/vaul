import type { OptionKind, SnapPoint } from '@vaul/core';

export const boolean = (value: string) => value !== 'false';
const snapPoint = (value: string): SnapPoint => (Number.isFinite(+value) ? +value : value);
const snapPoints = (value: string) =>
  value
    .split(',')
    .map((point) => point.trim())
    .filter(Boolean)
    .map(snapPoint);

type Parser = (value: string) => unknown;
type Schema = Record<string, Parser | null>;

// Other kinds have no attribute form and are only properties.
const parsers: { [K in OptionKind]?: Parser } = { boolean, number: Number, string: String, snapPoint, snapPoints };

export const schema = (options: Record<string, OptionKind>): Schema =>
  Object.fromEntries(Object.entries(options).map(([name, kind]) => [name, parsers[kind] ?? null]));

// Keep absent booleans undefined, including 'open' (uncontrolled).
export abstract class OptionsElement<T extends object> extends HTMLElement {
  static properties: Schema = {};
  static get observedAttributes() {
    return Object.entries(this.properties)
      .filter(([, parse]) => parse)
      .map(([name]) => name.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase()));
  }

  private values: T = {} as T;

  get options(): Readonly<T> {
    return this.values;
  }

  set options(options: T) {
    this.values = { ...options };
    this.update();
  }

  protected abstract update(): void;
  protected abstract dispose(): void;

  disconnectedCallback() {
    // Core and renderers can detach a whole subtree to wrap or move it.
    // Wait until synchronous DOM work finishes before tearing down its drawers.
    if (!this.isConnected)
      queueMicrotask(() => {
        if (!this.isConnected) this.dispose();
      });
  }

  attributeChangedCallback(name: string, previous: string | null, value: string | null) {
    if (previous === value) return;
    const key = name.replace(/-([a-z])/g, (_, letter: string) => letter.toUpperCase());
    const parse = (this.constructor as typeof OptionsElement).properties[key]!;
    this.values = { ...this.values, [key]: value == null ? undefined : parse(value) };
    this.update();
  }

  constructor() {
    super();
    // Properties set on HTML before customElements.define() shadow prototype setters.
    for (const key of ['options', ...Object.keys((this.constructor as typeof OptionsElement).properties)]) {
      if (!Object.prototype.hasOwnProperty.call(this, key)) continue;
      const value = Reflect.get(this, key);
      Reflect.deleteProperty(this, key);
      Reflect.set(this, key, value);
    }
  }

  connectedCallback() {
    if (this.style.display !== 'contents') this.style.display = 'contents';
  }
}

export function define(tag: string, element: CustomElementConstructor & { properties: Schema }) {
  for (const property of Object.keys(element.properties)) {
    Object.defineProperty(element.prototype, property, {
      get() {
        return this.options[property];
      },
      set(value) {
        this.options = { ...this.options, [property]: value };
      },
      configurable: true,
    });
  }
  if (!customElements.get(tag)) customElements.define(tag, element);
}
