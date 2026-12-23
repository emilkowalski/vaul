# Polish notes

Branch `polish`, from `3ca6970` (the working tree as it was). Each commit says what it changed and what it gained.

## 22 December 2026, overnight test pass

Uncommitted, on top of the working tree. It covered all six packages. Fixes went into the shared code where they could.

| Bug                                                                                                                             | Where                   | Fix                                                                                           | Checked on the iPhone           |
| ------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | --------------------------------------------------------------------------------------------- | ------------------------------- |
| Autofocus didn't open the iOS keyboard, Tab at a partial stop lost focus, and opening started a frame late                      | Angular                 | `directives.ts` renders in the press's own task instead of waiting for the zoneless scheduler | Yes                             |
| A drawer caught mid-open jumped fully open on release, up to 445 px in one frame. A tap outside while it opened flashed it open | Native scrolling on iOS | `swipe-away.ts` holds snapping off as the finger lifts                                        | Yes                             |
| Flicking away a short drawer raised onto the keyboard left the page dimmed for 320–880 ms. It now takes about 100–315 ms        | Native scrolling on iOS | `swipe-away.ts` measures against the top of the keyboard, not the bottom of the screen        | Yes                             |
| Closing a third nested drawer dropped the page back to its first-level scale                                                    | React                   | `background-core.ts` alternates two scale variables, as the SDK clears a closing drawer's     | Yes                             |
| Turning the phone with the keyboard open kept the old heights, so the end of a form was out of reach                            | Safari on iOS           | `keyboard.ts` starts over when the width changes, as it did for Chrome                        | Yes, and the iOS 27.3 simulator |
| Left and right drawers swapped sides in right-to-left pages                                                                     | Native scrolling on iOS | `style.css` uses physical `left` and `right`                                                  | Yes, and the iOS 17.5 simulator |

Each has a test that fails without its fix, except the right-to-left one, where the flip was reproduced by script before the fix. The nested drawer test already existed but passed by measuring mid-animation. The Angular, Svelte and Solid demos no longer force a synchronous render, which had hidden the Angular bugs. The nested example in the playground has a third level.

React passed 2,359 browser tests with 809 skipped, and the framework suite 832 with 48 skipped, with no failures. A randomised run of opens, drags, Escape, outside presses and rotations left the page restored and the drawer working in 672 of 672 sequences. No detached nodes or listeners remained after 30 opens. Opening a drawer adds no layout shift. On the iOS 17.5 simulator, all 20 playground examples opened and closed cleanly in all six packages. axe found nothing in Vaul's own markup. Timings match the 20 December numbers.

Left alone:

- In landscape Safari with the keyboard open, only 30–90 px of the page is left. With more than one tab open, the tab bar takes enough of that for Safari's keyboard toolbar to cover the text being typed. A drawer never rises past the top of the screen, which `keyboard.spec.ts` checks, so fixing it means allowing an exception.
- At an undimmed snap point, once focus has moved to the page, Escape is left to the page. v1 closed the drawer.
- The handle's label, "Resize drawer", doesn't say where the drawer is. That comes from UI SDK.
- An app that commits a controlled snap point from its own `setTimeout` shows the old stop for a frame.

## 20 December 2026 follow-up

These measurements compare the working tree at the start of this pass, including the local work on top of `6e06184`, with the updated production build. Chromium ran nine times per scenario at 4× CPU slowdown. Each value is the median. Both builds used the corrected frame recorder and in-page removal timing. The earlier series below used different code and timing.

| Scenario                         | Metric              |   Before |    After |
| -------------------------------- | ------------------- | -------: | -------: |
| Light native swipe               | Release to removal  |   722 ms |   220 ms |
| Heavy scaled native swipe        | Release to removal  |   844 ms |   333 ms |
| Heavy scaled native swipe        | Main-thread time    | 725.4 ms | 461.8 ms |
| Heavy scaled native swipe        | Style recalculation | 141.9 ms |  84.5 ms |
| Heavy scaled native swipe        | Gaps over 25 ms     |        3 |        1 |
| Heavy scaled native swipe        | Longest gap         |  83.3 ms |   100 ms |
| Heavy scaled native open         | First motion        |   155 ms |   153 ms |
| Heavy scaled pointer open        | First motion        |   205 ms |   201 ms |
| Heavy scaled pointer drag        | Main-thread time    | 704.3 ms | 724.1 ms |
| Heavy scaled pointer drag        | Gaps over 25 ms     |        0 |        0 |
| Heavy scaled pointer swipe       | Style recalculation | 135.5 ms |  92.4 ms |
| 300 closed drawers               | Mount               | 203.6 ms | 190.8 ms |
| 100 retained drawers             | Mount               | 303.6 ms | 236.9 ms |
| 100 retained drawers, 10 resizes | Main-thread time    | 627.7 ms | 172.7 ms |
| 100 retained drawers, 10 resizes | Script time         | 343.4 ms |   9.8 ms |
| 100 retained drawers, 10 resizes | Gaps over 25 ms     |       10 |        0 |

The clearest improvements were dismissal on native touch and resizing closed forms. All 27 pointer flicks and 18 native swipes closed in each build. First motion was similar. First-open work increased on the heavy scaled page, from 475.5 to 501.8 ms with a pointer and 547.7 to 586.5 ms on touch. The native swipe still had a long frame as the page became interactive again.

A separate control alternated which build ran first over six pairs per page. Heavy pointer drags were close on both builds, at 504.9 vs 507.4 ms unscaled and 701.5 vs 696.4 ms scaled. Scaled pointer swipe style work again fell, from 137.1 to 91.6 ms.

A native swipe can finish outside a discrete React event. The SDK used to read the old open state and start a second spring after an accepted close. Vaul now commits that request in time for the SDK's check. Release to removal measures from the input timestamp until the content leaves the DOM. The sheet can move offscreen sooner.

A retained drawer keeps its form state but suspends its measurements and resize listeners once the exit finishes. Ordinary closed drawers defer mounting the content effects. The default portal uses a shared `display: contents` parent to limit page-wide restyling on removal. Custom containers keep their original placement.

The keyboard guard that prevents a second scroll stays synchronous. The larger viewport and form code loads separately when fields are present or receive input, with an idle preload on iOS. Idle requests are shared between roots. On a touch at rest, Vaul looks up the current spring directly. It adjusts the SDK’s scroll animations at creation time.

### What ships

| Measurement                                |    Before |    After |
| ------------------------------------------ | --------: | -------: |
| npm archive                                |  55,945 B | 31,435 B |
| npm unpacked                               | 204,054 B | 91,423 B |
| Initial Vaul code and styles, SDK external |  19,161 B | 15,284 B |
| Initial JS with SDK                        |  65,001 B | 61,483 B |
| All reachable JS with SDK                  |  83,961 B | 85,796 B |
| Single bundle with SDK                     |  81,393 B | 82,611 B |

The JS rows use gzip per file with React external. The size script also retains its older combined gzip figures. Run `pnpm build`, `node scripts/size.js`, then `node scripts/bench.mjs --runs 9 --cpu 4 --json perf.json`. The app benchmark includes `?closed=100&retained` for repeated resizes with mounted forms. A full-feature download costs 1,835 B more compressed. Minifying published JS and CSS and moving keyboard work out of the initial graph reduces the archive and first download. Idle preloads may follow shortly afterward.

### Interaction checks

- On an iPhone 17 Pro with iOS 26.6.2, Safari and Chrome both moved from 148 px to 355 px to full height and dismissed without moving the page. A WebKit scroll-driven clip keeps the undimmed page usable outside the sheet. iOS versions without that support use the pointer driver for interactive stops.
- One long sequential swipe advances one stop. A single-stop pull can close past half the visible size. A two-finger interruption releases the stretch. Reduced motion skips the automatic bounce.
- Callback bindings follow driver changes. A refused close leaves `onClose` untouched. Tab can reveal a hidden control at a partial pointer stop. Controlled refusal moves focus back to the content.
- When ten drawers with 1,000 spans apiece were opened and closed, forced garbage collection left one detached tree, down from ten. An unrelated click and another collection cleared the last one.

The final production build passed 2,220 browser tests across eight Playwright projects. 772 were skipped by test conditions, with no failures or retries. Both TypeScript checks, eight unit tests and the packed consumer checks passed. The consumer check loads the exported stylesheet and checks the handle ref type under both module resolution modes. Eight server-rendering and hydration combinations in Chromium and WebKit left no shared portal hosts in the document after unmount.

### Earlier runs

The sections below preserve the original measurements and design decisions. This follow-up supersedes the older notes on keyboard loading, hit testing, gesture handling, animation scans and verification.

## Numbers from the earlier pass

Chromium, CPU throttled 4x, median of 7 runs. `dropped` counts frames that took more than 25 ms. `main` is main-thread time for the step.

| Scenario                                   | Step                       | Before                               | After                             |
| ------------------------------------------ | -------------------------- | ------------------------------------ | --------------------------------- |
| Heavy page, `shouldScaleBackground`, mouse | drag                       | 68 dropped, 2545 ms                  | 0 dropped, 811 ms                 |
|                                            | open                       | 14 dropped, first motion 282 ms      | 2 dropped, first motion 68 ms     |
|                                            | Escape                     | 12 dropped                           | 2 dropped                         |
|                                            | flick closed               | 18 dropped, 971 ms                   | 2 dropped, 562 ms                 |
| Heavy page, `shouldScaleBackground`, touch | swipe closed               | 36 dropped, 1490 ms                  | 7 dropped, 985 ms                 |
|                                            | open                       | 16 dropped, first motion 203 ms      | 2 dropped, first motion 103 ms    |
| 300 closed shadcn/ui drawers               | resize the window 10 times | 10 dropped, 1420 ms (1162 ms script) | 0 dropped, 221 ms (2 ms script)   |
|                                            | mount them                 | 245 ms                               | 217 ms                            |
|                                            | 60 pointer moves           | 51 ms                                | 17–39 ms                          |
| Light page, mouse or touch                 | every step                 |                                      | the same, within run-to-run noise |

The light page varies about 25% run to run, so I A/B'd it against the starting build back to back: no difference beyond noise, except the first open's script time, about 5 ms higher at 4x throttle in both pairs.

Size of `import { Drawer } from 'vaul'`, minified with esbuild, React external:

|                                              | Before                  | After                   |
| -------------------------------------------- | ----------------------- | ----------------------- |
| With UI SDK, without Vaul's lazy chunks      | 185.5 KB / 65.7 KB gzip | 177.2 KB / 63.4 KB gzip |
| Vaul's own code and CSS, without lazy chunks | 62.0 KB / 20.7 KB       | 55.3 KB / 18.8 KB       |
| Vaul's own code and CSS, all chunks          | 62.0 KB / 20.7 KB       | 64.0 KB / 21.3 KB       |
| With UI SDK, one file, no code splitting     | 222.5 KB / 79.1 KB      | 226.3 KB / 80.7 KB      |

To reproduce: `pnpm build`, then `node scripts/size.js` and `node scripts/bench.mjs` (it builds the test app into `test/.next-bench` and serves it on port 3210; `--runs`, `--cpu`, `--only <scenario>`, `--no-build`, `--json <file>`). The bench page is `test/src/app/bench/page.tsx`. For an A/B, swap `dist` and rerun with the same flags; compare medians, not single runs.

## What mattered

**The scaled page jank (#475) on desktop and Android.** It wasn't the clip path or the heavy page. UI SDK follows a drag by seeking a paused animation of each outlet's keyframes, and when those keyframes are a `transform`, Chrome repaints the whole page on every seek: 17 ms a frame on the bench page, even with `will-change`. Seeking a registered custom property, with the transform written as `var()`, costs about nothing. Vaul already did that on iOS (to dodge a WebKit crash), so the fix was deleting the other branch: the page follows `--vaul-page-expand` and `--vaul-page-scale` everywhere. Open and close got faster too. The page's scale now animates on the main thread, but the compositor keyframes never paid off, since the same repaints happened anyway. The page's spring is written out as keyframes like the drawer's, so they start together (the first version missed this; `opening.spec.ts` checks it now).

**Closed drawers cost nothing until they open.** `Drawer.Content` ran about twenty hooks and a window-resize subscription whether or not the drawer was open. Now it only hands UI SDK its options; everything the open drawer needs lives in `ContentElement`, which UI SDK renders only while the drawer is on screen. A page with a drawer per table row no longer re-renders all of them on resize.

**Code that only some pages need loads on its own.** The scroll-snap driver's helpers (`swipe-away.ts`) load only where that driver runs, so mouse-only pages never fetch them. Lifting other libraries' popups (`foreign-layers.ts`, with its `@ui-sdk/core` import) loads when the browser is idle. A drawer that opens before a chunk arrives attaches it when it does, so a drawer that's open on mount on a phone (`defaultOpen`) can go its first few hundred milliseconds without the catch, the stretch past open and closing as it leaves the screen. A chunk that fails to load is tried again by the next drawer that needs it. If you'd rather not have that window, moving `swipe-away.ts` back into the main bundle costs 6.8 KB minified for everyone.

**Snap points move by native scrolling on touch screens** (added after review, at your request). They always used the pointer driver, which moves the drawer from JavaScript once a frame; on iOS that's held to 60 Hz while native scrolling runs at the screen's rate, 120 Hz on ProMotion. UI SDK keeps them on the pointer driver because its scroller covers the page, which has to stay usable below the top stop. Vaul now lets taps through to the page around the drawer while it's usable (the viewport takes no taps, the drawer takes all of them), so bottom snap points go native with the default driver. Sequential snapping stays on the pointer driver. Getting there meant fixing two native-driver bugs that only show at a middle stop. First, `endAtOpen`'s range fix was undone each time UI SDK rebuilt the scroll-linked animations at rest. Second, UI SDK's 61 samples cut the corner where dimming starts. Together they left the overlay 2.7% dimmed and the page about 1% scaled where both should be untouched. A fast flick from the highest stop can dismiss in one gesture. Vaul uses the same velocity tracker and projection as the pointer driver and temporarily removes the intermediate scroll targets when the projected landing is closest to closed. Pausing or reversing restores them. The browser carries the momentum through the whole swipe.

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
