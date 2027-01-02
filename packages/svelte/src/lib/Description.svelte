<script lang="ts">
  import { part } from './context.svelte.js';
  import type { DescriptionProps } from './types.js';

  let { children, ref = $bindable(), ...attrs }: DescriptionProps = $props();
  const description = part('description');
</script>

<p {...attrs} bind:this={ref} {@attach description}>{@render children?.()}</p>
