# @vaul/core

This is the DOM binding used by Vaul's Vue, Svelte, Solid, Angular and Web Components packages. Applications generally use a framework package. The core has no React dependency.

The React entry keeps its existing UI SDK React components, refs, and event types. Both paths use UI SDK Drawer and the same Vaul source for gesture projection, driver selection, motion, stacking, container geometry, keyboard handling, focus and dismissal. The SDK version is pinned because the binding uses the low-level renderer helpers in `src/renderer.ts`. Check those helpers and rerun the framework suite before upgrading the SDK.

## Writing a binding

1. Call `createDrawer(options, parent)` once per root. Pass the nearest ancestor instance for nested drawers. Subscribe to state changes. The first call is synchronous.
2. Call `drawer.update(options)` with a complete snapshot when inputs change. Preserve absent booleans as `undefined`. An explicit `open={false}` means the owner controls the drawer.
3. Bind real DOM nodes on the client with `drawer.bind(part, element, props)`. Pass new part props to the returned binding's `update`. The portal moves to the specified container or body. The content gets a viewport for scrolling and motion. The renderer must tolerate those moves.
4. Keep the content and backdrop mounted while `state.present` is true, including during exit. Use `state.open` for the committed open state. Retained panels stay hidden while inactive. Render a button for a resizable handle and a decorative div otherwise.
5. Call each binding's `destroy()` before removing its node where possible. Unsubscribe and call `drawer.destroy()` on teardown.

Import `@vaul/core/style.css` once if your binding does not load it automatically. Consumer CSS supplies the surface, sizing, and layout. The [playground tests](../../playground/tests) exercise the public package entries with the same actions and assertions.
