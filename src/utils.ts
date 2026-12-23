import * as React from 'react';

type AnyProps = Record<string, any>;

export type AsChild = { asChild?: boolean };

/** The `data-slot` a design system passed, like shadcn/ui's, which wins over UI SDK's own. */
export const slotOf = (props: object) => (props as { 'data-slot'?: string })['data-slot'];

/** Attach a React 19 ref and honor the cleanup a callback ref may return. */
export function attachRef<T>(ref: React.Ref<T> | undefined, value: T | null): (() => void) | undefined {
  if (!ref) return;
  if (typeof ref === 'function') {
    const cleanup = ref(value);
    return typeof cleanup === 'function'
      ? cleanup
      : () => {
          ref(null);
        };
  }
  (ref as React.RefObject<T | null>).current = value;
  return () => {
    (ref as React.RefObject<T | null>).current = null;
  };
}

export function composeRefs<T>(...refs: (React.Ref<T> | undefined)[]): React.RefCallback<T> {
  return (value) => {
    const cleanups = refs.map((ref) => attachRef(ref, value));
    return () => cleanups.forEach((cleanup) => cleanup?.());
  };
}

/**
 * Merges props the way Radix's `asChild` did: the child's handlers run first and can
 * `preventDefault()` the part's, class names join, styles merge and refs compose.
 */
export function mergeProps(parent: AnyProps, child: AnyProps): AnyProps {
  const result: AnyProps = { ...parent };
  for (const key in child) {
    const childValue = child[key];
    const parentValue = parent[key];
    if (childValue === undefined) continue;
    if (/^on[A-Z]/.test(key) && typeof parentValue === 'function' && typeof childValue === 'function') {
      result[key] = (event: any, ...rest: unknown[]) => {
        const returned = childValue(event, ...rest);
        if (!event?.defaultPrevented) parentValue(event, ...rest);
        return returned;
      };
    } else if (key === 'className' && parentValue) {
      result.className = `${parentValue} ${childValue}`;
    } else if (key === 'style' && parentValue) {
      result.style = { ...parentValue, ...childValue };
    } else if (key === 'ref' && parentValue) {
      result.ref = composeRefs(parentValue, childValue);
    } else {
      result[key] = childValue;
    }
  }
  return result;
}

/**
 * Turns Radix's `asChild` into UI SDK's `render`: the only child becomes the rendered element,
 * and its own children become the part's children.
 */
export function asChildProps<Children>(asChild: boolean | undefined, children: Children) {
  if (!asChild) {
    return { element: undefined, children };
  }
  const child = React.Children.only(children as React.ReactNode);
  if (!React.isValidElement<AnyProps>(child)) {
    throw new Error('Vaul: a part with `asChild` needs a single element as its child.');
  }
  return { element: child, children: child.props.children as Children };
}

/**
 * Renders a part's element with Vaul's compatibility attributes. Used as a UI SDK `render`
 * function so that `data-state` follows the part's state, like it did on Radix.
 */
export function renderWith(
  tag: string,
  element: React.ReactElement<AnyProps> | undefined,
  extra?: (state: AnyProps) => AnyProps,
  slot?: string,
) {
  return (props: AnyProps, state: AnyProps) => {
    const own = { ...props, ...extra?.(state) };
    // UI SDK stamps its own `data-slot`; a caller's wins, since design systems style by it.
    if (slot !== undefined) own['data-slot'] = slot;
    if (element) {
      return React.cloneElement(element, mergeProps(own, element.props));
    }
    return React.createElement(tag, own);
  };
}

export const stateAttribute = (state: AnyProps) =>
  'open' in state ? { 'data-state': state.open ? 'open' : 'closed' } : {};

const subscribeToResize = (onChange: () => void) => {
  window.addEventListener('resize', onChange);
  return () => window.removeEventListener('resize', onChange);
};

const skipResize = () => () => {};

/** Kept current on resize. 0 on the server or while disabled. */
export function useWindowDimension(axis: 'width' | 'height' | null) {
  return React.useSyncExternalStore(
    axis ? subscribeToResize : skipResize,
    () => (axis === 'width' ? window.innerWidth : axis === 'height' ? window.innerHeight : 0),
    () => 0,
  );
}

export const useIsomorphicLayoutEffect = typeof window === 'undefined' ? React.useEffect : React.useLayoutEffect;
