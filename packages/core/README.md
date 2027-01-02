# @vaul/core

This is the DOM binding used by Vaul's Vue, Svelte, Solid, Angular and Web Components packages. Applications generally use a framework package. The core has no React dependency.

The React entry keeps its existing UI SDK React components, refs, and event types. Both paths use UI SDK Drawer and the same Vaul source for gesture projection, driver selection, motion, stacking, container geometry, keyboard handling, focus and dismissal. The SDK version is pinned because the binding uses the low-level renderer helpers in `src/renderer.ts`. Check those helpers and rerun the framework suite before upgrading the SDK.

## Writing an adapter

Read the [porting guide](PORTING.md). It's in the published package too, at `node_modules/@vaul/core/PORTING.md`. [`@vaul/conformance`](../conformance/README.md) runs the browser tests an adapter has to pass.

Import `@vaul/core/style.css` once if your adapter does not load it automatically. Consumer CSS supplies the surface, sizing, and layout.
