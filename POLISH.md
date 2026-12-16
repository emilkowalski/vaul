# Polish notes

Branch `polish`, from `3ca6970` (the working tree as it was). Each commit says what it changed and what it gained.

## Numbers

Chromium, CPU throttled 4x, median of 7 runs. `dropped` counts frames that took more than 25 ms. `main` is main-thread time for the step.

| Scenario | Step | Before | After |
| --- | --- | --- | --- |
| Heavy page, `shouldScaleBackground`, mouse | drag | 68 dropped, 2545 ms | 0 dropped, 811 ms |
| | open | 14 dropped, first motion 282 ms | 2 dropped, first motion 68 ms |
| | Escape | 12 dropped | 2 dropped |
| | flick closed | 18 dropped, 971 ms | 2 dropped, 562 ms |
| Heavy page, `shouldScaleBackground`, touch | swipe closed | 36 dropped, 1490 ms | 7 dropped, 985 ms |
| | open | 16 dropped, first motion 203 ms | 2 dropped, first motion 103 ms |
| 300 closed shadcn/ui drawers | resize the window 10 times | 10 dropped, 1420 ms (1162 ms script) | 0 dropped, 221 ms (2 ms script) |
| | mount them | 245 ms | 217 ms |
| | 60 pointer moves | 51 ms | 17–39 ms |
| Light page, mouse or touch | every step | | the same, within run-to-run noise |

The light page varies about 25% run to run, so I A/B'd it against the starting build back to back: no difference beyond noise, except the first open's script time, about 5 ms higher at 4x throttle in both pairs.

Size of `import { Drawer } from 'vaul'`, minified with esbuild, React external:

| | Before | After |
| --- | --- | --- |
| With UI SDK, without Vaul's lazy chunks | 185.5 KB / 65.7 KB gzip | 177.2 KB / 63.4 KB gzip |
| Vaul's own code and CSS, without lazy chunks | 62.0 KB / 20.7 KB | 55.3 KB / 18.8 KB |
| Vaul's own code and CSS, all chunks | 62.0 KB / 20.7 KB | 64.0 KB / 21.3 KB |
| With UI SDK, one file, no code splitting | 222.5 KB / 79.1 KB | 226.3 KB / 80.7 KB |

To reproduce: `pnpm build`, then `node scripts/size.js` and `node scripts/bench.mjs` (it builds the test app into `test/.next-bench` and serves it on port 3210; `--runs`, `--cpu`, `--only <scenario>`, `--no-build`, `--json <file>`). The bench page is `test/src/app/bench/page.tsx`. For an A/B, swap `dist` and rerun with the same flags; compare medians, not single runs.

## What mattered

**The scaled page jank (#475) on desktop and Android.** It wasn't the clip path or the heavy page. UI SDK follows a drag by seeking a paused animation of each outlet's keyframes, and when those keyframes are a `transform`, Chrome repaints the whole page on every seek: 17 ms a frame on the bench page, even with `will-change`. Seeking a registered custom property, with the transform written as `var()`, costs about nothing. Vaul already did that on iOS (to dodge a WebKit crash), so the fix was deleting the other branch: the page follows `--vaul-page-expand` and `--vaul-page-scale` everywhere. Open and close got faster too. The page's scale now animates on the main thread, but the compositor keyframes never paid off, since the same repaints happened anyway. The page's spring is written out as keyframes like the drawer's, so they start together (the first version missed this; `opening.spec.ts` checks it now).

**Closed drawers cost nothing until they open.** `Drawer.Content` ran about twenty hooks and a window-resize subscription whether or not the drawer was open. Now it only hands UI SDK its options; everything the open drawer needs lives in `ContentElement`, which UI SDK renders only while the drawer is on screen. A page with a drawer per table row no longer re-renders all of them on resize.

**Code that only some pages need loads on its own.** The scroll-snap driver's helpers (`swipe-away.ts`) load only where that driver runs, so mouse-only pages never fetch them. Lifting other libraries' popups (`foreign-layers.ts`, with its `@ui-sdk/core` import) loads when the browser is idle. A drawer that opens before a chunk arrives attaches it when it does, so a drawer that's open on mount on a phone (`defaultOpen`) can go its first few hundred milliseconds without the catch, the stretch past open and closing as it leaves the screen. A chunk that fails to load is tried again by the next drawer that needs it. If you'd rather not have that window, moving `swipe-away.ts` back into the main bundle costs 6.8 KB minified for everyone.

**Snap points move by native scrolling on touch screens** (added after review, at your request). They always used the pointer driver, which moves the drawer from JavaScript once a frame; on iOS that's held to 60 Hz while native scrolling runs at the screen's rate, 120 Hz on ProMotion. UI SDK keeps them on the pointer driver because its scroller covers the page, which has to stay usable below the top stop. Vaul now lets taps through to the page around the drawer while it's usable (the viewport takes no taps, the drawer takes all of them), so bottom snap points go native with the default driver. Sequential snapping stays on the pointer driver. Getting there meant fixing two native-driver bugs that only show at a middle stop. First, `endAtOpen`'s range fix was undone each time UI SDK rebuilt the scroll-linked animations at rest. Second, UI SDK's 61 samples cut the corner where dimming starts. Together they left the overlay 2.7% dimmed and the page about 1% scaled where both should be untouched. **One behavior changes on touch:** a hard flick down from the top stop now settles on the middle stop, as native sheets do, instead of closing. It still closes with a mouse, and MIGRATION.md says so. If you want the close back on touch, Vaul could watch the release velocity and close the drawer itself, but it would start from rest rather than carry the flick.

**Structure.** `index.tsx` (1,571 lines) is one file per part plus `root`, `content`, `focus`, `dismiss`, `drag-callbacks`, `snap-points`, `dom` and `types`. `forwardRef` is gone. In `keyboard.ts`, the room made below a field is its own unit (`roomToScroll`), and the nine variables only Chrome on iOS uses sit in one documented `chrome` object: `followKeyboard` went from 812 lines and 32 `let`s to 742 and 21. That costs 1.3 KB minified, since property names don't get shortened. The real-device comments moved with the code. Also removed: ESLint configs for packages that weren't installed, `next lint`, turbo, and create-next-app's README and logos.

## Tried, considered and dropped

- **Opening's layout work** (`keepInsets` cloning the drawer, `capHeight`, `frameToContainer`): about 2 ms of layout on open, even at 4x throttle. Not worth restructuring.
- **`endAtOpen`'s `document.getAnimations()` on touchstart**: it only brings forward a style recalc the next frame does anyway. Left alone.
- **Memoizing Root's context value**: Root only re-renders when `open`, the snap point or the portal container changes, and each of those changes the value anyway.
- **`foreign-layers.ts` watching the whole body subtree and walking the composed path on `pointerover`**: cheap in the bench, including a clock that changes every frame. Left alone.
- **Rendering `Drawer.Portal` once on the client with `useSyncExternalStore`** instead of a layout effect: it saved a render on mount, but after hydration the value flips in a passive effect, so a drawer that's open on load painted a frame later. Reverted.
- **Keeping the page's transform on the compositor during open and close** and switching to a variable only for drags (considered, not built): it would mean intercepting UI SDK's seek animation, and the numbers above show the variable alone already does better on open and close.
- **Moving the keyboard code into a lazy chunk** (considered, not built): it also keeps UI SDK from scrolling a focused field on desktop, so loading it late, or only on touch screens, would change desktop behavior.

## What to check on a real phone

- **Android Chrome, scaled background** (`/with-scaled-background`, the "Scaled background" cards in `/playground#layout`, and "Scaled background + nested" in `/playground#nesting`): open, drag slowly, flick closed, open a nested drawer. The page behind should scale and round in step with the drawer, with no stutter. This is the path that changed. On iPhone the same pages already worked this way, but check that the page starts scaling in the same frame the drawer starts rising, not a beat after.
- **Desktop Safari and Firefox, same pages, with a mouse**: the page's scale is now a registered custom property. Firefox supports `@property` from version 128.
- **iPhone and Android, open a drawer right after the page loads**, before it's idle: touch it while it's still opening (it should be caught where it's shown), pull it past open (the stretch), swipe it away (it should close as it leaves the screen). Then open the Radix Select in `/playground#layers` right after loading. These run from the lazy chunks.
- **iPhone, snap points** (`/with-snap-points`, "Three snap points" in `/playground#snap`): drags should feel like a plain drawer's. At the bottom and middle stops, tap and scroll the page beside and above the drawer; that relies on WebKit scrolling a viewport with `pointer-events: none` from a touch on its child, which I could only test in Chromium. At the top stop, a tap on the dimmed page closes it.
- **Chrome on iPhone and Safari, forms** (`/playground#forms`): the short docked drawer, the long form, switching fields, hiding the keyboard, rotating. `keyboard.ts` was regrouped, not changed, but this is where a slip would show.

## UI SDK changes worth asking for

- **Follow drags by writing outlet values, not by seeking a paused animation of them.** Seeking a `transform` repaints the whole page in Chrome every frame. Every app with outlet keyframes on a large element pays this. Vaul has worked around it; with the fix it could also go back to plain keyframes if wanted.
- **An option to sample springs as keyframes instead of `linear()`.** WebKit runs `linear()` on the main thread. Vaul deletes its `el.animate` interception (`retainSpringKeyframes`, `rewrite`).
- **An option to open a bottom sheet from the screen's edge** rather than 120 px below it. Vaul deletes `mixTranslate`, `startNow`, `captureInterruptedEntry` and `catchInPlace`.
- **Start release springs on the frame clock**, not the input event's timestamp. Vaul deletes most of `alignRelease` and the `data-dragging` observer.
- **Wait for every running animation on the sheet before unmounting**, not only those that start this frame. Vaul deletes its no-op `animate(null, { duration })` holds (`expectExit`, `holdExit`).
- **A switch to turn off the sheet's own keyboard following and focus reveal.** Vaul deletes `silence()` (replacing `scrollBy` on live elements) and the module-level visualViewport listeners that exist only to run before UI SDK's.
- **Don't `select()` a field that already has focus** when applying `initialFocus`. Vaul deletes `keepSelection`.
- **Don't focus a field on `touchend` after a drag past the tap slop.** Vaul deletes the `skipDragFocus` swap in `onTouchEnd`.
- **Dismiss a native sheet once it's out of view, without waiting for scroll rest.** Vaul deletes `closeOutOfSight`'s fake `scrollend`.
- **An option for the native driver's overscroll room.** Vaul deletes `endAtOpen`'s marker trimming and its `rangeEnd` rewrite.
- **Cache `findScrollAreas`.** It runs `querySelectorAll('*')` and `getComputedStyle` on every element of the sheet on every layout, which grows with the drawer's content.

## Design

Nothing I found needs an API break.

## Tests

Final run, on `1076f70`: `pnpm build` and `pnpm check-package` pass; the package check now also type-checks shadcn/ui-style wrappers (`forwardRef` with `ElementRef`, and `ComponentProps<typeof Drawer.Content>`). Unit tests: 7 passed. Playwright, all 8 devices: **2,098 passed, 1 failed, 645 skipped**.

- The failure: `directions.spec.ts:96` (left, iphone-landscape), "a release timestamp ahead of the clock still moves the drawer offscreen". It counted 3 animation frames and wants more than 3; the rest passed, and the drawer moved steadily off screen. Alone it passed 48/48, and 192/192 on all 8 devices in parallel. **Worth watching:** it failed under load three times across this branch's runs (twice on pixel) and never in the baseline run. I couldn't tie it to a change.
- After native snap points (`4c3ba95`), all 8 devices again: 2,103 passed, 1 failed (`directions.spec.ts:52`, left, chromium; 40/40 alone). New tests in `native-scroll.spec.ts` cover snap points scrolling natively: the driver, taps reaching the page below the top stop, stepping through the stops and closing, no dimming at the middle stop, and a tap on the dim closing it at the top.
- Baseline, on `3ca6970`: 2,088 passed, 8 failed, all passing alone: chromium `scroll.spec:125`; firefox `base.spec:19`, `:29`, `:35`; iphone and iphone-landscape `native-scroll.spec:87`; iphone-se `compat-2.spec:77`; pixel `native-scroll.spec:227`. Other flakes while working: `native-scroll.spec:87` on iPhone, `snap-points.spec:120` and `:173` on chromium, and `keyboard.spec:211` on iPhone (about 1 in 5, with or without lazy chunks).
- New tests: `scaled-background.spec.ts` checks that a drag doesn't animate the page's `transform` (it fails on the starting code); `opening.spec.ts` checks the page's spring is written out as keyframes, like the drawer's and overlay's.
- Also checked by hand: `renderToString` of the built package, and a Next server component importing `Drawer` parts, which rendered and opened with no errors (the `dist/index.js` facade has no `'use client'`, but the chunks it re-exports do).
