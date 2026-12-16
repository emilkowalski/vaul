> **Note**  
> This repo is unmaintained. I might come back to it at some point, but not in the near future. This was and always will be a hobby project and I simply don't have the time or will to work on it right now.

# Vaul 2

This branch builds a React 19 drawer on [UI SDK Drawer](https://ui-sdk.dev/docs/react/components/drawer). The examples below target the v2 beta in this checkout. See the [migration guide](MIGRATION.md) for version requirements, changed defaults, and the prop reference.

## A bottom drawer

```tsx
'use client';

import { Drawer } from 'vaul';

export function Notes() {
  return (
    <Drawer.Root>
      <Drawer.Trigger>Open notes</Drawer.Trigger>
      <Drawer.Portal>
        <Drawer.Overlay style={{ position: 'fixed', inset: 0, background: 'rgb(0 0 0 / 40%)' }} />
        <Drawer.Content className="notes">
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

The trigger opens the drawer. The portal places the overlay and panel outside your app layout. Give the panel a title so screen readers can identify it. Use `open` and `onOpenChange` on the root when another part of your app needs to control it.

## Gestures and scrolling

- Set `direction` to `"left"`, `"right"`, `"top"`, or `"bottom"` and style the matching edge.
- Use `snapPoints={[0.25, 0.5, 1]}` with a full-height panel for three stops. A handle lets keyboard users change stops with the arrow keys.
- Set `data-vaul-no-drag` on a text selection area, map, or slider. Passing `false` lets the drawer drag again.
- For a fixed footer, put the scrollable list between the header and footer in a flex column. [Playground example 4.8](test/src/app/playground/page.tsx) shows how to size the column at each stop.
