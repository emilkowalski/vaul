# @vaul/svelte

Drawer components for Svelte 5.29 and later. Use a Svelte-aware bundler such as SvelteKit or Vite with `@sveltejs/vite-plugin-svelte`. The package entry imports the shared Vaul stylesheet.

```sh
pnpm add @vaul/svelte
```

```svelte
<script lang="ts">
  import { Drawer } from '@vaul/svelte';

  let open = $state(false);
  let trigger = $state<HTMLButtonElement | null>(null);
</script>

<Drawer.Root {open} onOpenChange={(next) => (open = next)}>
  <Drawer.Trigger bind:ref={trigger}>Edit note</Drawer.Trigger>
  <Drawer.Portal>
    <Drawer.Overlay class="overlay" />
    <Drawer.Content class="sheet">
      <Drawer.Handle />
      <Drawer.Title>Edit note</Drawer.Title>
      <Drawer.Description>Write a note for your team.</Drawer.Description>
      <textarea aria-label="Note"></textarea>
      <Drawer.Close>Done</Drawer.Close>
    </Drawer.Content>
  </Drawer.Portal>
</Drawer.Root>

<style>
  :global(.overlay) {
    position: fixed;
    inset: 0;
    background: rgb(0 0 0 / 40%);
  }

  :global(.sheet) {
    position: fixed;
    inset: auto 0 0;
    padding: 1.5rem;
    border-radius: 1rem 1rem 0 0;
    background: white;
    color: #171717;
  }
</style>
```

Omit `open` to let Vaul manage the drawer. Use `defaultOpen` to start it open. For a controlled drawer, use `open` and `onOpenChange` as shown above. Leave `open` unchanged to decline a request. The root does not support `bind:open`.

Parts accept native attributes, Svelte 5 event handlers such as `onclick`, and `bind:ref` for the underlying element. Each part is also a named export. Render another `Drawer.Root` or `Drawer.NestedRoot` inside the content to nest drawers.

The portal renders inline on the server and moves to the document body or the supplied `container` on mount. Closed content is omitted by default. Set `keepMounted` on `Drawer.Content` or `forceMount` on `Drawer.Portal` to retain the hidden content and its local state.
