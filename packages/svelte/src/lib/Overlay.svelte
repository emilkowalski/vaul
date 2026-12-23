<script lang="ts">
  import { part, useDrawer } from './context.svelte.js';
  import type { OverlayProps } from './types.js';

  let { forceMount, children, ref = $bindable(), ...attrs }: OverlayProps = $props();
  const context = useDrawer();
  const overlay = part('overlay', () => ({ forceMount }));
</script>

{#if context.state.present && context.state.modal !== false}
  <div {...attrs} bind:this={ref} {@attach overlay}>
    {@render children?.()}
  </div>
{/if}
