<script lang="ts">
  import { part, pressEvents, useDrawer } from './context.svelte.js';
  import type { HandleProps } from './types.js';

  let { preventCycle, onclick, onkeydown, onkeyup, children, ref = $bindable(), ...attrs }: HandleProps = $props();
  const context = useDrawer();
  const events = pressEvents<HTMLButtonElement | HTMLDivElement>(() => ({ onclick, onkeydown, onkeyup }));
  const handle = part('handle', () => ({ preventCycle }));
  const resizable = $derived(context.state.resizable);
</script>

<svelte:element
  this={resizable ? 'button' : 'div'}
  type={resizable ? 'button' : undefined}
  {...attrs}
  bind:this={ref}
  {@attach events}
  {@attach handle}
>
  {#if children}<span data-vaul-handle-hitarea="" aria-hidden="true">{@render children()}</span>{/if}
</svelte:element>
