# Vaul 2

Vaul 2 keeps Vaul's API and look and runs on [UI SDK's Drawer](https://ui-sdk.dev/docs/react/components/drawer) instead of Radix Dialog and its own drag code. Most apps upgrade by bumping the version.

## Requirements

- React 19 or later, and `@types/react` 19.2.10 or later if you use TypeScript (UI SDK's types need it; older ones fail with TS2786 on the drawer's parts).
- An ESM-aware toolchain. Vaul 2 ships ES modules only, because UI SDK does. Next.js, Vite, Remix and other bundlers handle this already. Node can `require()` it from 20.19 and 22.12 on. Jest needs Vaul and `@ui-sdk/*` in `transformIgnorePatterns`' exceptions, or a switch to Vitest.
- The styles load with the JavaScript. If you bundle CSS yourself, import `vaul/style.css`.

## What stays the same

`Drawer.Root`, `Trigger`, `Portal`, `Overlay`, `Content`, `Handle`, `Title`, `Description`, `Close` and `NestedRoot` take the same props, including `asChild`, and the exported types (`DialogProps`, `WithFadeFromProps`, …) keep their names. `onDrag` and `onRelease` still receive a pointer event whose `currentTarget` is the drawer. The `data-vaul-*` attributes and `data-state` are still there, so selectors and Tailwind variants keep working, including shadcn/ui's `drawer.tsx` unchanged. `data-vaul-animate` and `data-vaul-delayed-snap-points` are kept for selectors but no longer change anything. `shouldScaleBackground` with `[data-vaul-drawer-wrapper]` scales and rounds the page the same way. Nested drawers step the parent back by the same 16px.

## What feels different

- **Releasing a drag.** v1 closed past 25% of the height or above a fixed speed. v2 projects where the drawer would coast from its speed, then settles on the nearest stop, the way iOS sheets do. A long slow drag closes once it passes the middle; a quick flick closes from anywhere. Tune it with `physics`.
- **The spring.** Opening, closing and settling use a spring fitted to iOS sheets instead of a 500ms curve, so an interrupted gesture keeps its momentum.
- **Inputs.** A press on an input, textarea, select or editable text no longer starts a drag, so text selection works. Use `data-vaul-no-drag` for other areas.
- **The handle.** Pressing `Drawer.Handle` cycles through the snap points and wraps around instead of closing from the last one. With snap points it's a labelled button that also responds to the arrow keys. Without them it's decorative, and pressing it no longer closes the drawer.
- **`Drawer.Close` with `dismissible={false}`.** It closes the drawer now. `dismissible={false}` stops drags, outside presses and Escape, not your own close button; in v1 the drawer had to be controlled to close at all. To keep it open, don't render a `Drawer.Close`.
- **The page under snap points.** v1 blocked the page at every snap point and only left the overlay transparent below `fadeFromIndex`. In v2 the page stays usable wherever it's undimmed, like Apple Maps: below the last snap point by default, or below `fadeFromIndex`/`modalAbove`. To block the page at every point, pass `fadeFromIndex={0}`, which dims it at every point too.
- **Focus on open.** The drawer focuses itself as it opens, from touch, mouse or keyboard, so a touch open keeps the on-screen keyboard down. v1 left focus on the trigger, which a modal drawer's inert page can't keep, and a `modal={false}` drawer closes on Escape only while focus is inside it. `autoFocus` focuses the first field instead. To keep focus on the page with `modal={false}`, call `preventDefault()` in `onOpenAutoFocus`; Escape then closes it once focus moves into it.
- **Reduced motion.** With `prefers-reduced-motion`, the drawer fades in place instead of sliding.

## Where it renders

The drawer shows in the browser's top layer, so it sits above everything without a z-index. `Drawer.Portal` still renders it at the end of `<body>`, as in v1, so a drawer inside a `<form>` isn't part of that form, and its `forceMount` keeps the content mounted while closed.

`container` renders the drawer into that element or shadow root (in a shadow root, touch dragging doesn't work yet, because of a UI SDK bug; mouse and pen do); a `container` on `Drawer.Portal` wins over the one on `Drawer.Root`. As in v1, where it shows follows its CSS: an overlay or drawer styled `position: absolute` stays inside the container's box and is clipped to its corners; one styled `fixed` covers the screen.

A drawer's own insets still place it, so a floating drawer like `fixed bottom-8 right-8 w-[400px]` keeps its gap from the edges. Vaul reads them each time the drawer opens and when the window resizes, and turns them into margins, because UI SDK positions the drawer itself. Insets changed while the drawer is open apply the next time it opens or the window resizes.

Without `Drawer.Portal`, the drawer renders where it is in your tree.

Selects, popovers and menus from other libraries that portal into `<body>` within a second of a press, hover, key or focus inside a drawer are lifted above it and stay usable, then put back when they leave the page or the last drawer closes. Any element added to `<body>` in that second is treated the same way. Anything else added to `<body>` stays under a modal drawer. To opt an element out, give it `data-vaul-no-elevate`.

Toasts go above open drawers too: Sonner's toaster is lifted automatically, even when it mounted long before the drawer. Give any other element that should stay above drawers, like another toast library's container, `data-vaul-elevate`. (`persistentElements` keeps an element usable but doesn't raise it above the drawer.)

With `modal={false}`, `Drawer.Overlay` renders nothing, as in v1, so the page stays usable.

## New props

| Prop                  | What it does                                                                                                                                                                                                                                                                                                                                             |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `driver`              | `"pointer"` (default) follows touch, mouse and pen. `"scroll-snap"` uses native scrolling for bottom drawers. `"auto"` picks scroll snap for bottom drawers on touch screens when no snap point leaves the page usable (no `modalAbove`, which `fadeFromIndex` and multiple snap points set), `expandOnScroll` isn't `false` and `handleOnly` isn't set. |
| `physics`             | Tunes the spring, fling projection and rubber band. Starts from `sheetPhysics.ios`.                                                                                                                                                                                                                                                                      |
| `modalAbove`          | The snap point at and below which the page stays usable. `fadeFromIndex` still works and maps onto this.                                                                                                                                                                                                                                                 |
| `modal="trap-focus"`  | Traps focus but leaves the page usable. Leave out `Drawer.Overlay` (or give it `pointer-events: none`), since a full-screen overlay still covers the page.                                                                                                                                                                                               |
| `onSnapPointChange`   | Runs with the new snap point and why it moved.                                                                                                                                                                                                                                                                                                           |
| `onDismissAttempt`    | Runs when `dismissible={false}` refused a close.                                                                                                                                                                                                                                                                                                         |
| `controller`          | Opens, closes and moves the drawer from anywhere. Create one with `createDrawerController()`.                                                                                                                                                                                                                                                            |
| `closeOnOutsidePress` | Whether a press outside closes it.                                                                                                                                                                                                                                                                                                                       |
| `themeColor`          | Dims `<meta name="theme-color">` with the overlay, so Safari's toolbars darken too.                                                                                                                                                                                                                                                                      |
| `preventEdgeSwipe`    | Keeps presses near the edges from starting iOS Safari's back gesture.                                                                                                                                                                                                                                                                                    |
| `persistentElements`  | Elements that stay usable while the page is inert.                                                                                                                                                                                                                                                                                                       |
| `expandOnScroll`      | Whether dragging scrollable content toward a larger snap point moves the drawer first.                                                                                                                                                                                                                                                                   |

`onOpenChange` now receives a second argument with `reason` (`"swipe"`, `"escape-key"`, `"outside-press"`, `"trigger-press"`, …) and `cancel()`.

## Props that no longer do anything

These are still accepted so upgrades compile, and are marked deprecated: `nested` (nesting is automatic), `closeThreshold`, `scrollLockTimeout`, `fixed`, `repositionInputs` (the drawer follows the on-screen keyboard on its own), `disablePreventScroll` and `preventScrollRestoration` (Vaul no longer positions `body` or moves the page's scroll to lock it). `noBodyStyles` still keeps `shouldScaleBackground` from turning `body` black.

## Testing with jsdom

jsdom has no `ResizeObserver`. Add a stub to your test setup:

```ts
globalThis.ResizeObserver ??= class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
```

## Fixed along the way

Radix's `onEscapeKeyDown`, `onPointerDownOutside`, `onFocusOutside` and `onInteractOutside` run as the event happens, as before, including when the drawer won't close. `onOpenAutoFocus` runs as the drawer opens, and `onCloseAutoFocus` as it starts closing, once the page is usable again; and with `preventDefault()` they keep the focus your handler chose, including an element on the page.

Swipes that fought page scroll, drawers jumping when the keyboard opened, broken `position: fixed` layouts, the iOS back gesture closing the page, third-party selects and popovers stuck under the drawer, nested horizontal drawers, `style.css` missing from `exports`, a stray selector in the stylesheet, React 19 warnings, and styles that beat your own: Vaul's visual defaults now use `:where()`. The exceptions are the handle's, which keep v1's specificity so CSS resets for `<button>` don't hide it, the rules that take the drawer's `position` and insets over for UI SDK's layout (see “Where it renders”), and the one that hides the focus ring on the drawer itself, which has one pseudo-class of specificity so Tailwind's `:-moz-focusring` reset doesn't bring it back. To show a ring on the drawer, style `[data-vaul-drawer]:focus-visible` outside a cascade layer.
