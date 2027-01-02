<script lang="ts">
  import { part } from './context.svelte.js';
  import type { TitleProps } from './types.js';

  let { children, ref = $bindable(), ...attrs }: TitleProps = $props();
  const title = part('title');
</script>

<h2 {...attrs} bind:this={ref} {@attach title}>{@render children?.()}</h2>
