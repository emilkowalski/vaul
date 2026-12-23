import { flushSync, mount as mountComponent, unmount } from 'svelte';
import type { Mount } from '../../../playground/src/demo.js';
import Fixture from './Fixture.svelte';

export const mount: Mount = (target, demo) => {
  const component = mountComponent(Fixture, { target, props: { demo } });
  flushSync();
  return {
    // Left to Svelte's own scheduler, as in an app, rather than flushed.
    update: (next) => component.update(next),
    destroy: () => void unmount(component),
  };
};
