import { Component, ViewEncapsulation, createComponent, input } from '@angular/core';
import { createApplication } from '@angular/platform-browser';
import type { Demo, Mount } from '../../../playground/src/demo';
import { Drawer } from '@vaul/angular';

@Component({
  selector: 'vaul-demo',
  host: { style: 'display: contents' },
  encapsulation: ViewEncapsulation.None,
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
  templateUrl: './drawer-demo.html',
})
class DrawerDemo {
  readonly demo = input.required<Demo>();
  readonly prefix = input('');
}

export const mount: Mount = async (target, demo) => {
  const app = await createApplication();
  const component = createComponent(DrawerDemo, { environmentInjector: app.injector });
  target.appendChild(component.location.nativeElement);
  app.attachView(component.hostView);

  component.setInput('demo', demo);
  app.tick();
  return {
    // Left to Angular's own scheduler, as in an app: without zone.js it renders a task later.
    update: (next) => component.setInput('demo', next),
    destroy() {
      app.destroy();
    },
  };
};
