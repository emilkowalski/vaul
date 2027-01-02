import type { DrawerInstance, DrawerState, PartName, PartProps } from '@vaul/core';
import type { HTMLAttributes } from 'svelte/elements';
import { on } from 'svelte/events';
import { getContext, setContext, untrack } from 'svelte';

interface Context {
  drawer: DrawerInstance;
  readonly state: DrawerState;
  readonly forceMount?: boolean;
}

const key = Symbol('Vaul');

export function provide(context: Context) {
  setContext(key, context);
}

export function parentDrawer() {
  return getContext<Context | undefined>(key)?.drawer;
}

export function useDrawer() {
  const context = getContext<Context | undefined>(key);
  if (!context) throw new Error('Drawer parts must be rendered inside <Drawer.Root>.');
  return context;
}

export function part<P extends PartName>(name: P, props?: () => PartProps[P]) {
  const { drawer } = useDrawer();
  return (node: HTMLElement) => {
    // Track options separately so changing a prop never detaches a live drawer.
    const options = $derived(props?.());
    const initial = untrack(() => options);
    const binding = untrack(() => drawer.bind(name, node, initial));
    $effect(() => {
      const next = options;
      if (next && next !== initial) untrack(() => binding.update(next));
    });

    return () => {
      binding.destroy();
      // Svelte removes DOM before attachment cleanup. Core may have restored
      // a moved element to its original position during cleanup.
      if (name === 'portal' || name === 'content') node.remove();
    };
  };
}

// Svelte normally delegates these events to the app root. Run the handlers
// at the button first so preventDefault() can cancel the corresponding press.
export function pressEvents<T extends HTMLElement>(
  handlers: () => Pick<HTMLAttributes<T>, 'onclick' | 'onkeydown' | 'onkeyup'>,
) {
  return (node: T) => {
    const click = on(node, 'click', (event) => handlers().onclick?.call(node, event));
    const keydown = on(node, 'keydown', (event) => handlers().onkeydown?.call(node, event));
    const keyup = on(node, 'keyup', (event) => handlers().onkeyup?.call(node, event));
    return () => {
      click();
      keydown();
      keyup();
    };
  };
}
