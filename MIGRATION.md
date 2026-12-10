# Vaul 2

Vaul 2 keeps Vaul's API and look and runs on [UI SDK's Drawer](https://ui-sdk.dev/docs/react/components/drawer) instead of Radix Dialog and its own drag code. Most apps upgrade by bumping the version.

## Requirements

- React 19 or later.
- The styles load with the JavaScript. If you bundle CSS yourself, import `vaul/style.css`.

## What stays the same

`Drawer.Root`, `Trigger`, `Portal`, `Overlay`, `Content`, `Handle`, `Title`, `Description`, `Close` and `NestedRoot` take the same props, including `asChild`. The `data-vaul-*` attributes and `data-state` are still there, so selectors and Tailwind variants keep working, including shadcn/ui's `drawer.tsx` unchanged. `shouldScaleBackground` with `[data-vaul-drawer-wrapper]` scales and rounds the page the same way. Nested drawers step the parent back by the same 16px.

## What feels different

- **Releasing a drag.** v1 closed past 25% of the height or above a fixed speed. v2 projects where the drawer would coast from its speed, then settles on the nearest stop, the way iOS sheets do. A long slow drag closes once it passes the middle; a quick flick closes from anywhere. Tune it with `physics`.
- **The spring.** Opening, closing and settling use a spring fitted to iOS sheets instead of a 500ms curve, so an interrupted gesture keeps its momentum.
- **Inputs.** A press on an input, textarea, select or editable text no longer starts a drag, so text selection works. Use `data-vaul-no-drag` for other areas.
- **The handle.** Pressing `Drawer.Handle` cycles through the snap points and wraps around instead of closing. With snap points it's a labelled button that also responds to the arrow keys. Without them it's decorative.
- **Reduced motion.** With `prefers-reduced-motion`, the drawer fades in place instead of sliding.

## Where it renders

The drawer renders in place, in the browser's top layer, so it sits above everything without a portal or z-index. `Drawer.Portal` is still accepted and does nothing; pass `container` to render inside a specific element, like a shadow root.

Selects, popovers, menus and toasts that portal into `document.body` while a drawer is open are lifted above it and stay usable. To opt an element out, give it `data-vaul-no-elevate`.

## New props

| Prop                  | What it does                                                                                                                                               |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `driver`              | `"pointer"` (default) follows touch, mouse and pen. `"scroll-snap"` uses native scrolling for bottom drawers. `"auto"` picks scroll snap on touch screens. |
| `physics`             | Tunes the spring, fling projection and rubber band. Starts from `sheetPhysics.ios`.                                                                        |
| `modalAbove`          | The snap point at and below which the page stays usable. `fadeFromIndex` still works and maps onto this.                                                   |
| `modal="trap-focus"`  | Traps focus but leaves the page usable.                                                                                                                    |
| `onSnapPointChange`   | Runs with the new snap point and why it moved.                                                                                                             |
| `onDismissAttempt`    | Runs when `dismissible={false}` refused a close.                                                                                                           |
| `controller`          | Opens, closes and moves the drawer from anywhere. Create one with `createDrawerController()`.                                                              |
| `closeOnOutsidePress` | Whether a press outside closes it.                                                                                                                         |
| `themeColor`          | Dims `<meta name="theme-color">` with the overlay, so Safari's toolbars darken too.                                                                        |
| `preventEdgeSwipe`    | Keeps presses near the edges from starting iOS Safari's back gesture.                                                                                      |
| `persistentElements`  | Elements that stay usable while the page is inert.                                                                                                         |
| `expandOnScroll`      | Whether dragging scrollable content toward a larger snap point moves the drawer first.                                                                     |

`onOpenChange` now receives a second argument with `reason` (`"swipe"`, `"escape-key"`, `"outside-press"`, `"trigger-press"`, …) and `cancel()`.

## Props that no longer do anything

These are still accepted so upgrades compile, and are marked deprecated: `nested` (nesting is automatic), `closeThreshold`, `scrollLockTimeout`, `fixed`, `repositionInputs` (the drawer follows the on-screen keyboard on its own), `noBodyStyles`, `disablePreventScroll` and `preventScrollRestoration` (Vaul no longer restyles `body` or moves the page's scroll).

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

Swipes that fought page scroll, drawers jumping when the keyboard opened, broken `position: fixed` layouts, the iOS back gesture closing the page, third-party selects and popovers stuck under the drawer, nested horizontal drawers, `style.css` missing from `exports`, a stray selector in the stylesheet, React 19 warnings, and styles that beat your own (Vaul's defaults now use `:where()`).
