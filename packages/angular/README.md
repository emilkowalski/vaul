# @vaul/angular

Vaul drawers for Angular 22. Install `@vaul/angular` and import the stylesheet once in your global CSS so it also reaches drawers rendered under `document.body`.

```css
@import '@vaul/angular/styles.css';
```

The parts are standalone. Apply them to native elements to keep Angular event handlers, styles, classes, and template references on the elements you author.

```ts
import { Component, signal } from '@angular/core';
import { Drawer } from '@vaul/angular';

@Component({
  selector: 'app-preferences',
  imports: [
    Drawer.Root,
    Drawer.Trigger,
    Drawer.Portal,
    Drawer.Overlay,
    Drawer.Content,
    Drawer.Handle,
    Drawer.Title,
    Drawer.Description,
    Drawer.Close,
  ],
  template: `
    <ng-container vaulRoot [(open)]="open" [snapPoints]="[0.5, 1]" #drawer="vaulRoot">
      <button vaulTrigger>Preferences</button>
      <div vaulPortal>
        @if (drawer.state().present) {
          <div vaulOverlay></div>
          <div vaulContent>
            <button vaulHandle type="button"></button>
            <h2 vaulTitle>Preferences</h2>
            <p vaulDescription>Choose how to receive updates.</p>
            <label><input type="checkbox" /> Email me</label>
            <button vaulClose>Done</button>
          </div>
        }
      </div>
    </ng-container>
  `,
})
export class Preferences {
  readonly open = signal(false);
}
```

## State and options

- Omit `[(open)]` for an uncontrolled drawer. Use `defaultOpen` to start it open.
- Bind `[open]` and listen to `(openChange)` to decide which changes to accept. Leaving the bound value unchanged declines the request. The same pattern works with `[activeSnapPoint]` and `(activeSnapPointChange)`.
- Pass the full `DialogProps` object to `[options]` on `vaulRoot` and `ContentProps` to `[options]` on `vaulContent`. Replace these objects when values change. Individual inputs take precedence. The root's `onOpenChange` callback runs before `openChange` and can call `details.cancel()`.
- Put another `vaulRoot` inside the content to nest a drawer. `vaulNestedRoot` is an alias.
- The handle is an attribute component that wraps projected children in a hit area. Use a `button` for two or more snap points and a `div` for a decorative handle. If the count can change, switch with `@if (drawer.state().resizable)`. A template reference on the handle exposes the native element at `.element.nativeElement`.

## Rendering

Keep the portal in the template. The example uses `present` so Angular removes the content after the exit animation. To preserve local form state, omit the `@if` and set `forceMount` on the portal or `keepMounted` on the content. Static templates retain their Angular views while closed. The core hides inactive parts and manages their bindings.

During server rendering the overlay and content start hidden. The browser binds the parts and moves the portal after Angular renders. Use Angular CLI or a build pipeline that runs the Angular linker for partially compiled libraries.
