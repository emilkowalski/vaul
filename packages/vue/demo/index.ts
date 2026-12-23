import { createApp, h, shallowRef } from 'vue';
import type { Demo, Mount } from '../../../playground/src/demo';
import DemoDrawer from './DemoDrawer.vue';

// A caller can reuse and mutate its options between updates. Keep the
// previous vnode's props intact so Vue can detect a change.
function snapshot(demo: Demo): Demo {
  return {
    ...demo,
    options: { ...demo.options },
    nested: demo.nested && snapshot(demo.nested),
  };
}

export const mount: Mount = (target, demo) => {
  const current = shallowRef(snapshot(demo));
  const app = createApp(() => h(DemoDrawer, { demo: current.value }));
  app.mount(target);

  return {
    update(next) {
      current.value = snapshot(next);
    },
    destroy() {
      app.unmount();
    },
  };
};
