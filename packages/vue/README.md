# @vaul/vue

Vue 3.5 drawer components. Install with `pnpm add @vaul/vue`. The package imports Vaul's base styles, so use a bundler that supports CSS imports. For Vite SSR, include `@vaul/vue` and `@vaul/core` in `ssr.noExternal` if Node tries to load the CSS directly.

```vue
<script setup lang="ts">
import { ref } from 'vue';
import { Drawer } from '@vaul/vue';

const open = ref(false);
</script>

<template>
  <Drawer.Root v-model:open="open">
    <Drawer.Trigger>Show details</Drawer.Trigger>
    <Drawer.Portal>
      <Drawer.Overlay class="overlay" />
      <Drawer.Content class="drawer">
        <Drawer.Handle />
        <Drawer.Title>Order details</Drawer.Title>
        <Drawer.Description>Your order is ready for pickup.</Drawer.Description>
        <Drawer.Close>Close</Drawer.Close>
      </Drawer.Content>
    </Drawer.Portal>
  </Drawer.Root>
</template>

<style>
.overlay {
  position: fixed;
  inset: 0;
  background: rgb(0 0 0 / 40%);
}
.drawer {
  position: fixed;
  inset: auto 0 0;
  background: white;
  padding: 1.5rem;
  border-radius: 1rem 1rem 0 0;
}
</style>
```

- Omit `v-model:open` for an uncontrolled drawer. Use `default-open` to start it open. Plain `v-model` is an alias for `v-model:open`.
- With `:open="open"` and `@open-change="handleChange"`, your `handleChange(next, details)` callback decides whether to update the value. Calling `details.cancel()` also prevents a model update.
- Use `:snap-points="[0.4, 1]"` and `v-model:active-snap-point` to control the resting point.
- Put a second `Drawer.Root` or `Drawer.NestedRoot` inside the first drawer's content for a nested drawer.
- Each DOM part forwards attributes and native events. A template ref on a part exposes its native node as `.element`, which is null while unmounted. All parts are also named exports.
- During SSR, portal markup renders inline. On mount, Vaul moves it into the supplied container or the document body. Closed content is omitted unless you use `force-mount` on the portal or content, or `keep-mounted` on the content.
