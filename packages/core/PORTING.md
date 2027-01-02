# Porting Vaul

`@vaul/core` is a whole drawer without a renderer. It handles gestures, springs, snap points, focus, scroll locking, the on-screen keyboard, stacking and ARIA. An adapter renders eight elements, hands them to core and passes options along.

Don't add a pointer listener, an animation or a focus call to an adapter. If a drawer misbehaves, the cause is almost always a node, an option or a render that reached core wrong or late.

Native platforms like SwiftUI and Flutter are out of scope, since core needs a DOM.

If your stack renders HTML and has no component framework in the browser, skip to [Server-rendered HTML](#server-rendered-html).

## The API

```ts
import { createDrawer, partOptions, rootOptions, shouldMount } from '@vaul/core';
import '@vaul/core/style.css';

const drawer = createDrawer(options, parentDrawer);
const unsubscribe = drawer.subscribe((state) => {}); // Runs once right away, then on every change.
drawer.update(options); // The full set of options, not a patch.
const binding = drawer.bind('content', element, props);
binding.update(props);
binding.destroy();
drawer.destroy();
```

| Export                       | Use                                                                    |
| ---------------------------- | ---------------------------------------------------------------------- |
| `state.open`                 | Whether the drawer is open.                                            |
| `state.present`              | Whether it's on screen. Stays true until the exit animation ends.      |
| `state.resizable`            | Whether it has more than one snap point. The handle is a button if so. |
| `rootOptions`, `partOptions` | Every option and its kind. Generate your prop declarations from them.  |
| `shouldMount`                | Whether the overlay or content belongs in the tree.                    |
| `DialogProps`, `PartProps`   | The types of the root's options and each part's.                       |

The kinds are `boolean`, `number`, `string`, `snapPoint`, `snapPoints`, `value` and `callback`. `modal` is listed as a boolean but also takes `'trap-focus'`, so handle it by name if your framework checks or parses types.

`createDrawer` works on the server, where it only reads options. `bind` throws there. The adapters here import `@vaul/core/style.css` themselves. Node can't load a CSS file, so server rendering then needs a bundler.

## Write the adapter

1. **Root.** Call `createDrawer` once per mounted root, not once per render. Pass the nearest root above it as the second argument, or `undefined`. Put the instance and its state in context, and clear any portal props left there by an outer drawer. Render the children and no element of your own.
2. **State.** Subscribe and store the state in whatever makes your framework render again. `drawer.state` has the first value. Every change is a new object.
3. **Options.** Call `drawer.update` with every option when any of them changes. Pass a new object each time. Calling it after every render is safe, since subscribers only hear about changes to the state.
4. **Parts.** Render the element for each part, then bind it once it's in the document. Update the binding when its options change. Children can bind before their parents, since core waits a microtask and sorts the order out.

   | Part          | Element                                                   | Options                                                                     |
   | ------------- | --------------------------------------------------------- | --------------------------------------------------------------------------- |
   | `trigger`     | `<button type="button">`                                  | `disabled`, `focusableWhenDisabled`, `payload`, `shortcut`                  |
   | `portal`      | `<div style="display: contents">`                         | `container`, `forceMount`                                                   |
   | `overlay`     | `<div>`                                                   | `forceMount`, which does nothing and is only there for old code             |
   | `content`     | `<div>`                                                   | `initialFocus`, `finalFocus`, `keepMounted`, `forceMount` and six callbacks |
   | `title`       | `<h2>`                                                    |                                                                             |
   | `description` | `<p>`                                                     |                                                                             |
   | `handle`      | `<button type="button">` if `state.resizable`, or `<div>` | `preventCycle`                                                              |
   | `close`       | `<button type="button">`                                  | `value`, `action`                                                           |

   Split options from DOM attributes with `Object.keys(partOptions[part])`. Everything else goes on the element, and a ref should give the user that element. Preact 10 and React 18 need `forwardRef` for that.

5. **Mounting.** Always render the portal, and keep its `display: contents` when the user passes a `style`. Render the overlay while `shouldMount('overlay', state)` and the content while `shouldMount('content', state, contentProps, portalProps)`. Core sets `hidden` on content that stays mounted while closed. Render it as well, with `hidden={!state.present || props.hidden}`, so server HTML and the moment before binding are right.
6. **Disabled triggers.** Set the native `disabled` attribute only when `disabled && !focusableWhenDisabled`.
7. **The handle.** It's a different element when `state.resizable` flips, so make the framework replace it, for example with `key={tag}`. The old one unbinds and the new one binds, like any other part. Core adds an empty hit area inside the handle when it binds. If your handle accepts children, always render `<span data-vaul-handle-hitarea="" aria-hidden="true">` yourself with the children inside, even when there are none. Core won't move nodes you render, and only checks for the span once.
8. **Teardown.** Destroy a part's binding before its element is removed. In Preact and React, the cleanup of a layout effect is early enough. Core puts moved nodes back when a binding is destroyed, so the renderer finds them where it left them. When the root unmounts, unsubscribe and destroy the drawer. That destroys any bindings left, and destroying a binding after that does nothing, so it doesn't matter whether your framework cleans up parents or children first. Without it the page stays scaled and inert.

Core sets `id`, `role`, `aria-*`, `data-state`, its other `data-*` attributes and inline styles on bound elements. Don't render them, and don't let a re-render remove what you didn't set. A `style` string does that when the framework replaces the whole attribute, and core's inline styles go with it. Take a style object, or apply the string with `element.style.setProperty` and remove the properties that are gone.

Here are the parts in a framework-neutral shape. `context`, `onMounted`, `onUpdated` and `beforeUnmount` stand in for your framework's own. The mounting rule is outside the component that binds, so the binding lives exactly as long as its element. It leaves out the root, the portal, refs, the wrapper from [question 1](#1-what-happens-when-a-node-it-owns-is-moved) and the empty handlers from [question 2](#2-does-it-delegate-events-to-an-app-root).

```jsx
function Bound({ name, tag: Tag, props, attributes }) {
  const { drawer } = context();
  const keys = Object.keys(partOptions[name]);
  const options = () => Object.fromEntries(keys.map((key) => [key, props[key]]));

  let binding;
  onMounted((element) => (binding = drawer.bind(name, element, options())));
  onUpdated(() => binding.update(options()));
  beforeUnmount(() => binding.destroy());

  return <Tag {...without(props, keys)} {...attributes} />;
}

function Trigger(props) {
  // `disabled` is an option of the trigger, so it isn't in the attributes unless you put it back.
  const disabled = props.disabled && !props.focusableWhenDisabled;
  return <Bound name="trigger" tag="button" props={props} attributes={{ type: 'button', disabled }} />;
}

function Overlay(props) {
  const { state } = context();
  return shouldMount('overlay', state) ? <Bound name="overlay" tag="div" props={props} /> : null;
}

function Content(props) {
  const { state, portalProps } = context();
  if (!shouldMount('content', state, props, portalProps)) return null;
  return <Bound name="content" tag="div" props={{ ...props, hidden: !state.present || props.hidden }} />;
}

function Handle(props) {
  const { state } = context();
  const tag = state.resizable ? 'button' : 'div';
  const type = state.resizable ? 'button' : undefined;
  const children = (
    <span data-vaul-handle-hitarea="" aria-hidden="true">
      {props.children}
    </span>
  );
  return <Bound key={tag} name="handle" tag={tag} props={{ ...props, children }} attributes={{ type }} />;
}
```

## Four questions about your framework

Answer these before you write the parts. Each one is a bug an adapter here has had. The test named under each fails when the answer is wrong.

### 1. What happens when a node it owns is moved?

Core moves the portal to `document.body`, or to `container`. It also puts a `<div>` around the content, for scrolling. Your renderer still thinks both are where it rendered them. It breaks when it inserts a sibling before a moved node, or removes one from a parent that no longer has it.

Vue inserts new nodes next to existing ones. A Vue fragment leaves two empty text nodes in the DOM. The adapter wraps the portal and content in one, so those stay behind as anchors in the original parent.

```js
return name === 'content' || name === 'portal' ? h(Fragment, [node]) : node;
```

Svelte removes the DOM first and cleans up after. Destroying the binding then puts the node back in the page, so the adapter removes it again.

```js
return () => {
  binding.destroy();
  if (name === 'portal' || name === 'content') node.remove();
};
```

Solid and Angular needed neither. **Preact and React fragments leave nothing in the DOM, so Vue's fix does nothing there.** Wrap the portal and the content each in a `<div style="display: contents">`. Core never moves the wrapper, so the renderer always has a node in the right place. `@vaul/web` does this.

**Tests:** `container, cancellation, live props and teardown while open` for the content, and `a sibling that renders on its own next to an open drawer` for the portal. Each may be the only one that fails. Nodes left behind also fail `no overlay on non-modal, switching renderer leaves no detached portals`.

### 2. Does it delegate events to an app root?

Handlers can go wrong in two ways here. Check both, even if your framework doesn't delegate.

**They never run.** Some frameworks listen for clicks once, on the element the app was mounted in. The portal leaves that element, so handlers inside the drawer stop running. Vue, Angular and Preact listen on each element, so this one doesn't affect them.

Solid delegates. The adapter registers the portal as another root once it's bound.

```js
binding = drawer.bind(name, element, options);
if (name === 'portal') registerDelegatedRoot(element);
```

**They run too late.** Core listens on the trigger, close and handle themselves. A handler that runs after core's can't cancel the press with `event.preventDefault()`. Each of those elements needs its `click`, `keydown` and `keyup` listeners before you bind it. Svelte delegates, so its adapter attaches them directly. Preact adds a listener when the first handler arrives, which can be after binding. Give those parts empty handlers when the user passed none, or passed `undefined`. Preact 11 also treats `onclick` and `onClick` as two listeners, so use one name for both.

No test covers the second one. Put a handler that calls `preventDefault()` on a trigger, both at the start and added later, and check that the drawer stays closed.

**Test:** `the framework's own event handlers run inside the moved portal`.

### 3. When does it render after a callback?

iOS opens the keyboard only for a field focused during the tap. Core opens the drawer inside the tap and focuses the field as soon as the content is bound. So everything between a state change and the bound content has to finish in microtasks. A render in a timeout, an animation frame or a scheduler's task is too late. So is binding from an effect that runs after paint. Use the one that runs before it, such as a layout effect.

Vue, Svelte, Solid and Preact render in a microtask, which is early enough. Angular without zone.js renders in a later task. The adapter asks for a render itself after telling the owner.

```ts
this.openChange.emit(open);
queueMicrotask(() => {
  if (!this.app.destroyed) this.app.tick();
});
```

A late render also makes core think the owner refused a new snap point, since the old value is still there when it checks.

**Test:** `autofocus reaches the field before the press is over`. It fails in desktop browsers too, so you don't need a phone to catch it. `Tab keeps focus visible when the owner accepts or refuses expansion` fails for the snap point.

### 4. How does an omitted boolean arrive?

It has to reach core as `undefined`. `open: false` means the owner controls the drawer and wants it closed. `modal: false` and `dismissible: false` turn defaults off.

Vue turns an absent boolean prop into `false`. The adapter gives each one an explicit default.

```js
const optionalBoolean = { type: Boolean, default: undefined };
```

Angular's `booleanAttribute` does the same to `undefined`, so its inputs check first.

```ts
const optionalBoolean = (value) => (value == null ? undefined : booleanAttribute(value));
```

An attribute with no value, like `<drawer-root default-open>`, means true.

**Test:** `modal semantics, focus and exit order`. Nearly every other test fails with it, because nothing opens.

## Which adapter to copy

| Your framework                                                                                                                                     | Copy                                                                              |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Renders components again and compares a virtual tree, like Preact. Use the wrapper from [question 1](#1-what-happens-when-a-node-it-owns-is-moved) | [Vue](https://github.com/emilkowalski/vaul/tree/main/packages/vue/src)            |
| Runs components once and updates through signals                                                                                                   | [Solid](https://github.com/emilkowalski/vaul/tree/main/packages/solid/src)        |
| Compiles templates and attaches code to elements                                                                                                   | [Svelte](https://github.com/emilkowalski/vaul/tree/main/packages/svelte/src/lib)  |
| Adds behavior to elements the user writes, like directives                                                                                         | [Angular](https://github.com/emilkowalski/vaul/tree/main/packages/angular/src)    |
| Has no renderer in the browser                                                                                                                     | [Web Components](https://github.com/emilkowalski/vaul/tree/main/packages/web/src) |

Read the comments in its source too. Each records a bug. What they cover is in the four questions above, so you can write an adapter without them.

## Write the fixture

The suite drives your adapter through one module. It exports `mount`, renders the `Demo` it's given and nothing more.

```ts
import type { Mount } from '@vaul/conformance';

export const mount: Mount = (target, demo) => {
  // Render <Fixture demo={demo} prefix="" /> into target.
  return {
    update(next) {}, // Render again with `next`, keeping the same drawer.
    destroy() {}, // Unmount.
  };
};
```

Render this, with your own components for the capitalized tags. The class names and test IDs have to match.

```jsx
<Root {...demo.options}>
  <Trigger class="demo-trigger" data-testid={prefix + 'trigger'}>
    {demo.trigger}
  </Trigger>
  {demo.late && <Late register={demo.late} />}
  <Portal forceMount={demo.forceMount}>
    <Overlay class="demo-overlay" data-testid={prefix + 'overlay'} />
    <Content {...demo.content} class="demo-content" data-testid={prefix + 'content'}>
      <Handle preventCycle={demo.preventCycle} data-testid={prefix + 'handle'} />
      <div class="demo-body" tabindex={demo.list ? 0 : undefined} data-testid={prefix + 'scroller'}>
        <Title class="demo-title">{demo.heading}</Title>
        <Description class="demo-description">{demo.description}</Description>
        {demo.noDrag && (
          <div data-vaul-no-drag="" data-testid={prefix + 'no-drag'}>
            Drag here to select text
          </div>
        )}
        {demo.list && (
          <ol class="demo-list">
            {demo.list.map((text) => (
              <li>{text}</li>
            ))}
          </ol>
        )}
        {demo.onPress && (
          <button type="button" onClick={demo.onPress} data-testid={prefix + 'action'}>
            Press
          </button>
        )}
        {demo.input && <input class="demo-input" aria-label="Note" placeholder="Write a note" />}
        {demo.nested && <Fixture demo={demo.nested} prefix={prefix + 'nested-'} />}
      </div>
      <Close class="demo-close" data-testid={prefix + 'close'}>
        Close
      </Close>
    </Content>
  </Portal>
</Root>
```

- Pass `demo.options` through as it is. A key that isn't there must stay `undefined`.
- `onPress` uses the framework's normal event syntax. That's what it tests.
- `Late` is a component with its own state. It calls `register` once with a function that takes `true` or `false`, and renders `<p data-testid="late">Late</p>` while the last value was `true`.
- Let `update` render the way an app would. Forcing a synchronous render hides the answer to question 3. It hid the Angular bug here. Preact's `render()` is synchronous, so keep the demo in the state of a component and set that.
- Copy the demo if your framework compares by identity. The caller may reuse the object.

## Run the suite

Bundle the fixture and its dependencies into one browser-ready ES module. Leave the CSS out, since the test page loads it. Use your framework's build plugin, or esbuild if it only needs JSX. This is Preact's:

```sh
npm install --save-dev @vaul/conformance esbuild
npx vaul-conformance --install
npx esbuild fixture.jsx --bundle --format=esm --outfile=dist/fixture.js --loader:.css=empty \
  --jsx=automatic --jsx-import-source=preact --define:process.env.NODE_ENV=\"production\"
npx vaul-conformance dist/fixture.js
```

`--install` downloads the browsers and is only needed once. Start with one browser, then run them all.

```sh
npx vaul-conformance dist/fixture.js --project=chromium
npx vaul-conformance dist/fixture.js --project=chromium -g "autofocus"
npx vaul-conformance dist/fixture.js --serve
```

`--serve` prints a URL with the examples, for you to open and try. A full run takes a few minutes and prints the version it passed. Eight tests are always skipped. The accessibility check only runs in Chromium, and Playwright can't send native swipes to the `iphone` project. Try those on a phone.

| What fails                                          | Look at                                                                                               |
| --------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Everything, with `mount() failed`                   | The error after it. A bare import in the bundle, a missing `mount` export, or JSX compiled for React. |
| Everything, waiting for the content                 | [Question 4](#4-how-does-an-omitted-boolean-arrive), then whether `subscribe` causes a render.        |
| Anything that opens a drawer twice, or unmounts one | [Question 1](#1-what-happens-when-a-node-it-owns-is-moved).                                           |
| Only `autofocus reaches the field`                  | [Question 3](#3-when-does-it-render-after-a-callback).                                                |
| Only `a sibling that renders on its own`            | [Question 1](#1-what-happens-when-a-node-it-owns-is-moved), for the portal.                           |
| Only `the handle becomes a button and back`         | [Step 7](#write-the-adapter). The new element was never bound.                                        |
| Only `unmounting an open drawer`                    | [Step 8](#write-the-adapter). The drawer was never destroyed.                                         |
| Only `retained input`                               | `shouldMount` without the portal's props.                                                             |
| Only `programmatic reopen`                          | A root that creates a second drawer when its options change.                                          |

If one test fails once and passes alone, run it again with `--repeat-each=10` before you change anything.

## Server-rendered HTML

LiveView, Rails, htmx, Blazor and plain templates don't need an adapter. Use the custom elements in `@vaul/web`. Import it once in your browser bundle and write the drawer in your templates.

```html
<style>
  vaul-root,
  vaul-trigger,
  vaul-portal {
    display: contents;
  }
  vaul-portal:not(:defined) {
    display: none;
  }
</style>

<vaul-root id="note" snap-points="0.5, 1">
  <vaul-trigger>Edit note</vaul-trigger>
  <vaul-portal>
    <vaul-overlay class="shade"></vaul-overlay>
    <vaul-content class="sheet">
      <vaul-handle></vaul-handle>
      <vaul-title>Edit note</vaul-title>
      <vaul-description>Write a note for your team.</vaul-description>
      <div id="note-body"><!-- Update this part from the server. --></div>
      <vaul-close>Done</vaul-close>
    </vaul-content>
  </vaul-portal>
</vaul-root>
```

After it upgrades, the DOM no longer matches what the server sent. Each part holds a native element, and an inner `<div>` with the drawer in it has moved to `<body>`. An update that expects the original markup will put it back.

| The server updates a parent by   | Closed drawer | Open drawer                                                |
| -------------------------------- | ------------- | ---------------------------------------------------------- |
| Replacing its HTML               | Keeps working | Closes at once and cleans up                               |
| Morphing it                      | Keeps working | Stays open. Its content is rebuilt, so typed text is lost. |
| Morphing it, skipping the drawer | Keeps working | Stays open with everything in it                           |

So tell the library to skip the drawer, and update a part inside it instead.

| Library           | Skip the drawer                                                                                                                 |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| LiveView          | `phx-update="ignore"` on a parent with an `id`                                                                                  |
| Turbo             | `data-turbo-permanent` on a parent with an `id`                                                                                 |
| htmx              | `hx-preserve` on a parent with an `id`, or point `hx-target` at an element inside the drawer                                    |
| Idiomorph         | Return `false` from `beforeNodeMorphed`                                                                                         |
| morphdom          | Return `false` from `onBeforeElUpdated`                                                                                         |
| Blazor (untested) | Keep the drawer in a component whose `ShouldRender` returns `false`. Blazor tracks nodes by position, so don't let it diff one. |

To change what's inside an open drawer, target an element in it by `id`, like `#note-body` above. It's still in the document, just not under `<vaul-root>`.

**Attributes looked up from a parent.** Anything found by walking up the DOM isn't found from inside the drawer, because the drawer is under `<body>`.

- LiveView sends events from outside any view to the main one. In a nested LiveView, use a hook in the original markup and `pushEvent`.
- htmx inherits `hx-target`, `hx-headers` and the rest from parents. Put them on an element inside the drawer.
- Turbo links and forms lose their frame. Name it with `data-turbo-frame`.
- A form around the drawer doesn't contain its fields. Put the `<form>` inside the drawer.

**State from the server.** Leave `open` off to let the drawer manage itself. To control it, set `open="false"` or `open="true"` and listen for `vaul-open-change`. If the drawer is skipped by morphs, set the property from JavaScript, since the new attribute won't arrive.

```js
const root = document.getElementById('note');
root.addEventListener('vaul-open-change', (event) => {
  root.open = event.detail.open;
});
```

**Leaving the page.** With Turbo Drive or LiveView navigation, close open drawers first. Core restores the page's scroll and inert elements when a drawer closes or its root is removed.
