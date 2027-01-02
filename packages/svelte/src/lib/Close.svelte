<script lang="ts">
  import { part, pressEvents } from './context.svelte.js';
  import type { CloseProps } from './types.js';

  let { value, action, onclick, onkeydown, onkeyup, children, ref = $bindable(), ...attrs }: CloseProps = $props();
  const events = pressEvents<HTMLButtonElement>(() => ({ onclick, onkeydown, onkeyup }));
  const close = part('close', () => ({ value, action }));
</script>

<button type="button" {...attrs} {value} bind:this={ref} {@attach events} {@attach close}>
  {@render children?.()}
</button>
