<script lang="ts">
  import type { Demo } from '@vaul/conformance';
  import { Drawer } from '@vaul/svelte';
  import Late from './Late.svelte';

  let { demo }: { demo: Demo } = $props();

  export function update(next: Demo) {
    demo = next;
  }
</script>

{#snippet drawer(item: Demo, prefix: string)}
  <Drawer.Root {...item.options}>
    <Drawer.Trigger class="demo-trigger" data-testid={prefix + 'trigger'}>{item.trigger}</Drawer.Trigger>
    {#if item.late}
      <Late register={item.late} />
    {/if}
    <Drawer.Portal forceMount={item.forceMount}>
      <Drawer.Overlay class="demo-overlay" data-testid={prefix + 'overlay'} />
      <Drawer.Content {...item.content} class="demo-content" data-testid={prefix + 'content'}>
        <Drawer.Handle preventCycle={item.preventCycle} data-testid={prefix + 'handle'} />
        <!-- svelte-ignore a11y_no_noninteractive_tabindex (Scrollable lists need keyboard access.) -->
        <div class="demo-body" tabindex={item.list ? 0 : undefined} data-testid={prefix + 'scroller'}>
          <Drawer.Title class="demo-title">{item.heading}</Drawer.Title>
          <Drawer.Description class="demo-description">{item.description}</Drawer.Description>
          {#if item.noDrag}
            <div data-vaul-no-drag="" data-testid={prefix + 'no-drag'}>Drag here to select text</div>
          {/if}
          {#if item.list}
            <ol class="demo-list">
              {#each item.list as label}
                <li>{label}</li>
              {/each}
            </ol>
          {/if}
          {#if item.onPress}
            <button type="button" onclick={item.onPress} data-testid={prefix + 'action'}>Press</button>
          {/if}
          {#if item.input}
            <input class="demo-input" aria-label="Note" placeholder="Write a note" />
          {/if}
          {#if item.nested}
            {@render drawer(item.nested, prefix + 'nested-')}
          {/if}
        </div>
        <Drawer.Close class="demo-close" data-testid={prefix + 'close'}>Close</Drawer.Close>
      </Drawer.Content>
    </Drawer.Portal>
  </Drawer.Root>
{/snippet}

{@render drawer(demo, '')}
