# @vaul/conformance

The browser tests every Vaul adapter has to pass. React, Vue, Svelte, Solid, Angular and Web Components run this same suite.

```sh
npm install --save-dev @vaul/conformance
npx vaul-conformance --install
npx vaul-conformance dist/fixture.js
```

`--install` downloads Chromium, WebKit and Firefox. The last command serves your module in a test page and runs every test in five browser projects: `chromium`, `webkit`, `firefox`, `iphone` and `pixel`. It exits with 0 when they all pass.

## The module

Pass a browser-ready ES module with its dependencies bundled. Chunks beside it are served too. It exports one function.

```ts
import type { Mount } from '@vaul/conformance';

export const mount: Mount = (target, demo) => {
  // Render `demo` into `target` with your adapter.
  return {
    update(next) {}, // Render `next` in place.
    destroy() {}, // Unmount and leave nothing behind.
  };
};
```

The [porting guide](../core/PORTING.md) has the markup a fixture renders and the steps to write an adapter. In an installed project it's at `node_modules/@vaul/core/PORTING.md`.

The page loads `@vaul/core/style.css` and its own styles. Leave CSS out of the module.

## Run part of it

Anything after the module goes to Playwright.

```sh
npx vaul-conformance dist/fixture.js --project=chromium
npx vaul-conformance dist/fixture.js --project=iphone -g "autofocus"
npx vaul-conformance dist/fixture.js --serve
```

`--serve` prints a URL with the examples, for you to try by hand. Traces of failed tests go to `test-results/`.

A partial run never reports a pass. Quote the version from the last line of a full run when you list a port.
