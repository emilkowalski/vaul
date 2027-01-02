<script lang="ts">
  import { createDrawer } from '@vaul/core';
  import { onDestroy, untrack } from 'svelte';
  import { parentDrawer, provide } from './context.svelte.js';
  import type { DrawerRootProps } from './types.js';

  let { children, ...props }: DrawerRootProps = $props();

  const options = $derived({
    ...props,
    snapPoints: props.snapPoints?.slice(),
    physics: props.physics && { ...props.physics },
    persistentElements: Array.isArray(props.persistentElements)
      ? props.persistentElements.slice()
      : props.persistentElements,
  });
  const initial = untrack(() => options);
  const drawer = createDrawer(initial, parentDrawer());
  let current = $state.raw(drawer.state);
  const unsubscribe = drawer.subscribe((next) => (current = next));

  provide({
    drawer,
    get state() {
      return current;
    },
  });

  $effect.pre(() => {
    const next = options;
    if (next !== initial) untrack(() => drawer.update(next));
  });

  onDestroy(() => {
    unsubscribe();
    drawer.destroy();
  });
</script>

{@render children?.()}
