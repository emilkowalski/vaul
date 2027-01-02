# @vaul/solid

Drawer components for Solid 2. Install `@vaul/solid` in a project using `solid-js` and `@solidjs/web` 2.0.6 or later in the 2.x series.

```tsx
import { createSignal } from 'solid-js';
import { Drawer } from '@vaul/solid';

export function Notes() {
  const [open, setOpen] = createSignal(false);

  return (
    <Drawer.Root open={open()} onOpenChange={setOpen}>
      <Drawer.Trigger>Open notes</Drawer.Trigger>
      <Drawer.Portal>
        <Drawer.Overlay style={{ position: 'fixed', inset: '0', background: 'rgb(0 0 0 / 40%)' }} />
        <Drawer.Content class="notes">
          <Drawer.Handle />
          <Drawer.Title>Notes</Drawer.Title>
          <Drawer.Description>Save a note for later.</Drawer.Description>
          <label>
            Note
            <textarea />
          </label>
          <Drawer.Close>Done</Drawer.Close>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
```

```css
.notes {
  position: fixed;
  inset: auto 0 0;
  max-height: 95dvh;
  overflow-y: auto;
  padding: 1rem;
  background: white;
  border-radius: 1rem 1rem 0 0;
}
```

- Omit `open` for an uncontrolled drawer. Use `defaultOpen` to start it open. With `open`, the owner can ignore a request by leaving the signal unchanged.
- Set `keepMounted` on `Drawer.Content` to preserve form fields across openings. A closed retained panel is hidden on the server and client.
- Nest another `Drawer.Root` inside the panel to stack drawers. Each root uses its nearest parent automatically.
- Use Solid's native `class`, `style`, `ref` and event props on the parts. The handle renders a button when there are multiple snap points, otherwise a div.

The package imports the shared behavior CSS. Use a bundler that handles CSS imports, including for SSR. With Vite, use `@solidjs/vite-plugin` and set TypeScript's `jsxImportSource` to `@solidjs/web`. For hydration, enable `ssr: true` in the plugin. Portals render in place on the server and move to the chosen container or document body on mount.
