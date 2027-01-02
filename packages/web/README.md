# @vaul/web

Native custom elements for Vaul drawers. Install with `pnpm add @vaul/web`. Import the package in your browser entry to register the elements and load the base CSS. This example works in a plain HTML project with a CSS-aware bundler such as Vite.

```html
<style>
  vaul-portal:not(:defined) {
    display: none;
  }
  .shade {
    position: fixed;
    inset: 0;
    background: rgb(0 0 0 / 40%);
  }
  .sheet {
    position: fixed;
    inset: auto 0 0;
    background: white;
    padding: 1.5rem;
    border-radius: 1rem 1rem 0 0;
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
      <textarea aria-label="Note"></textarea>
      <vaul-close>Done</vaul-close>
    </vaul-content>
  </vaul-portal>
</vaul-root>

<script type="module">
  import '@vaul/web';
</script>
```

## Options and events

Use kebab-case attributes for HTML and camelCase properties for JavaScript. An empty boolean attribute means true. Write `modal="false"` or `dismissible="false"` to turn a default off. Set complex values such as `root.controller`, `portal.container`, arrays and callbacks as properties. Assigning `.options` replaces the whole set of options for that element.

Omit `open` for an uncontrolled drawer. Use `default-open` to start it open. For a controlled drawer, accept a request by assigning `open` or leave the property unchanged to decline it.

```js
const root = document.querySelector('vaul-root');
root.open = false;
root.addEventListener('vaul-open-change', (event) => {
  root.open = event.detail.open;
});
```

- `vaul-open-change` carries `{ open, details }` and `vaul-snap-point-change` carries `{ snapPoint, details }`. Call `event.preventDefault()` to cancel either request.
- The root also dispatches `vaul-close`, `vaul-animation-end` with `{ open }`, and `vaul-dismiss-attempt` with the dismissal details. Read `root.state` for committed state.
- Use the callback properties for drag, release, focus and outside interactions. For example, set `content.onEscapeKeyDown = event => event.preventDefault()`.

## DOM access

Parts use light DOM. Each custom element stays in place while Vaul moves the portal's inner div into the document body or the supplied container. Nest another `vaul-root` or `vaul-nested-root` inside the content to stack drawers. Closed content stays in the DOM, hidden, and retains form values.

Parts copy `class`, `title`, `aria-label` and `aria-labelledby` to the native node. Use `.element` for inline styles, other attributes, listeners and direct DOM updates. For example, `document.querySelector('vaul-trigger').element.dataset.testid = 'edit'` targets the button. The handle switches between a div and a button as snap points change, so listen for clicks on the stable `vaul-handle` host. Portal descendants live outside the root's DOM subtree once connected.

The package also exports the constructors individually and as `Drawer.Root`, `Drawer.Trigger`, etc., along with `createDrawerController` and `sheetPhysics`. In SSR applications, import this package in the browser and hide unregistered portal markup as in the example.
