> **Note**  
> This repo is unmaintained. I might come back to it at some point, but not in the near future. This was and always will be a hobby project and I simply don't have the time or will to work on it right now.

# Vaul 2

This checkout includes drawers for React, Vue, Svelte, Solid, Angular, and plain HTML. The packages are local betas. The [migration guide](MIGRATION.md) covers the React API and v1 compatibility.

## Try the same drawer in each framework

Use Node 24 and pnpm 8.8.0. From the repository root, run `pnpm install --frozen-lockfile` and `pnpm playground`. Open [the playground](http://127.0.0.1:3460/), choose an example, then switch frameworks. The example stays selected. Each switch destroys the previous drawer and mounts the new one. Use **Copy link** to share a particular combination.

| Framework | Entry | Example |
| --- | --- | --- |
| React 19 | `vaul` | [React](#a-bottom-drawer) |
| Vue 3.5+ | `@vaul/vue` | [Components and v-model](packages/vue/README.md) |
| Svelte 5.29+ | `@vaul/svelte` | [Components and snippets](packages/svelte/README.md) |
| Solid 2.0.6+ | `@vaul/solid` | [Components and signals](packages/solid/README.md) |
| Angular 22 | `@vaul/angular` | [Standalone directives and global styles](packages/angular/README.md) |
| Web Components | `@vaul/web` | [Custom elements and events](packages/web/README.md) |

Use the framework's own templates, refs, and event handlers. The root options share the same meanings. In a controlled drawer the owner accepts a request by updating the bound state. To keep form values, use `forceMount` on the portal. Static Angular templates and light DOM custom elements retain their nodes while hidden. The Angular example uses `@if` to unmount after exit.

## Development

- `pnpm build:frameworks` builds React, the [shared core](packages/core/README.md), and the five new packages. Run `pnpm type-check:frameworks` after building.
- `pnpm build:playground` builds the packages and all examples. Run `pnpm -C playground start` to serve an existing build. Rebuild after changing source files.
- `pnpm check:frameworks` packs the core, the five adapters and `@vaul/conformance`, then type-checks the adapters together in an empty consumer without React.
- The frameworks in the playground, tests and scripts come from [one list](playground/frameworks.ts).
- After building, `pnpm size:frameworks` reports initial and fully loaded gzip bytes, including styles and UI SDK and excluding framework peers. Tarball sizes are separate. Use `pnpm --silent size:frameworks --json` to save a baseline.
- With the built playground running, `CPU=4 RUNS=5 pnpm --silent bench:frameworks > results.jsonl` measures the first open and close and five warm cycles for each framework with a basic drawer and a 500-row list. It uses Chromium on desktop and an emulated Pixel with 4× CPU slowdown. Frame intervals come from `requestAnimationFrame`. Compare runs on the same machine with other tests stopped.
- `pnpm exec playwright install chromium firefox webkit` installs the browser engines. After building the playground, use `pnpm test:frameworks` for the shared tests or `pnpm test:frameworks --project=chromium -g 'controlled'` for a subset. The runner starts the static server automatically. Set `VAUL_PLAYGROUND_URL` to test an existing deployment.
- `pnpm test` runs the existing React unit and browser tests. The iPhone and Pixel Playwright projects use emulation. Test mobile Safari and Chrome on hardware for keyboard, system gestures, and momentum scrolling.

## Porting

To bring Vaul to another framework, wrap [`@vaul/core`](packages/core/README.md) and follow the [porting guide](packages/core/PORTING.md). `npx vaul-conformance <module>` runs the browser tests that every adapter here passes.

A community port is listed here only if it passes the full suite, with the suite version beside it.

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
