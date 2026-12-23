import type { drawer } from '@ui-sdk/core/drawer';
import { applyRenderAttrs, attrs, bind, commit, releaseAttrs, subscribe, takeOwnId } from '@ui-sdk/core/renderer';

export type Primitive = ReturnType<typeof drawer>;
type Slot = Parameters<Primitive['part']>[0];
type Props<S extends Slot> = import('@ui-sdk/core').PropsOf<typeof drawer, S>;

// Keep the low-level renderer boundary in one place. The pinned SDK owns
// slot semantics, event handling, authored IDs, labels and live attributes.
export function mountSlot<S extends Slot>(
  sdk: Primitive,
  name: S,
  element: HTMLElement,
  props: Props<S>,
  decorate?: (attrs: import('@ui-sdk/core').Attrs) => Record<string, string | undefined>,
  // On iOS the SDK moves a rotated sheet while the dialog itself stays upright.
  motionTarget = element,
) {
  const part = sdk.part(name, props);
  takeOwnId(part, element.getAttribute('id'));
  const slot = element.getAttribute('data-slot');
  const paint = () => {
    const next = attrs(part);
    if (slot !== null) next['data-slot'] = slot;
    applyRenderAttrs(element, decorate ? { ...next, ...decorate(next) } : next);
  };
  paint();
  const off = subscribe(part, paint);
  const unbind = bind(part, motionTarget);
  paint();
  return {
    update(next: Props<S>) {
      commit(part, next);
      paint();
    },
    destroy() {
      off();
      unbind();
      releaseAttrs(element, 'render');
    },
  };
}

export function mountOutlet(
  sdk: Primitive,
  element: HTMLElement,
  keyframes: NonNullable<Props<'outlet'>['keyframes']>,
) {
  // The page is an animation target only. Leave its attributes alone.
  const part = sdk.part('outlet', { keyframes });
  return bind(part, element);
}

/** Move a framework-owned node back before its renderer tries to remove it. */
export function move(element: HTMLElement, target: Node) {
  if (element.parentNode === target) return;
  const marker = element.ownerDocument.createComment('vaul');
  element.before(marker);
  target.appendChild(element);
  return () => {
    if (element.parentNode === target && marker.parentNode) marker.replaceWith(element);
    else marker.remove();
  };
}
