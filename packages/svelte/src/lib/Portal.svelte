<script lang="ts">
  import { part, provide, useDrawer } from './context.svelte.js';
  import type { PortalProps } from './types.js';

  let { container, forceMount, children, ref = $bindable(), ...attrs }: PortalProps = $props();
  const context = useDrawer();
  const portal = part('portal', () => ({ container, forceMount }));

  provide({
    drawer: context.drawer,
    get state() {
      return context.state;
    },
    get forceMount() {
      return forceMount;
    },
  });
</script>

<div {...attrs} style:display="contents" bind:this={ref} {@attach portal}>
  {@render children?.()}
</div>
