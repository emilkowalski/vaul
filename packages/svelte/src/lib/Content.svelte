<script lang="ts">
  import { part, useDrawer } from './context.svelte.js';
  import type { ContentProps } from './types.js';

  let {
    keepMounted,
    forceMount,
    initialFocus,
    finalFocus,
    onOpenAutoFocus,
    onCloseAutoFocus,
    onEscapeKeyDown,
    onPointerDownOutside,
    onFocusOutside,
    onInteractOutside,
    children,
    ref = $bindable(),
    ...attrs
  }: ContentProps = $props();
  const context = useDrawer();
  const content = part('content', () => ({
    keepMounted,
    forceMount,
    initialFocus,
    finalFocus,
    onOpenAutoFocus,
    onCloseAutoFocus,
    onEscapeKeyDown,
    onPointerDownOutside,
    onFocusOutside,
    onInteractOutside,
  }));
  const present = $derived(context.state.present);
</script>

{#if present || keepMounted || forceMount || context.forceMount}
  <div {...attrs} hidden={!present || attrs.hidden} bind:this={ref} {@attach content}>
    {@render children?.()}
  </div>
{/if}
