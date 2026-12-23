<script lang="ts">
  import { shouldMount } from '@vaul/core';
  import { part, useDrawer } from './context.svelte.js';
  import type { OverlayProps } from './types.js';

  let { forceMount, children, ref = $bindable(), ...attrs }: OverlayProps = $props();
  const context = useDrawer();
  const overlay = part('overlay', () => ({ forceMount }));
</script>

{#if shouldMount('overlay', context.state)}
  <div {...attrs} bind:this={ref} {@attach overlay}>
    {@render children?.()}
  </div>
{/if}
