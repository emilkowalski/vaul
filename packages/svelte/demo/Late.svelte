<script lang="ts">
  import { untrack } from 'svelte';
  import type { Demo } from '@vaul/conformance';

  let { register }: { register: NonNullable<Demo['late']> } = $props();
  let shown = $state(false);
  untrack(() => register)((next) => (shown = next));
</script>

{#if shown}
  <p data-testid="late">Late</p>
{/if}
