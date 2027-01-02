import { createSignal, For, Show, untrack } from 'solid-js';
import { render } from '@solidjs/web';
import { Drawer } from '@vaul/solid';
import type { Demo, Mount } from '@vaul/conformance';

function Late(props: { register: NonNullable<Demo['late']> }) {
  const [shown, show] = createSignal(false);
  untrack(() => props.register)((next) => show(next));
  return (
    <Show when={shown()}>
      <p data-testid="late">Late</p>
    </Show>
  );
}

function Example(props: { demo: Demo; prefix: string }) {
  const id = (name: string) => props.prefix + name;
  return (
    <Drawer.Root {...props.demo.options}>
      <Drawer.Trigger class="demo-trigger" data-testid={id('trigger')}>
        {props.demo.trigger}
      </Drawer.Trigger>
      <Show when={props.demo.late}>{(late) => <Late register={late()} />}</Show>
      <Drawer.Portal forceMount={props.demo.forceMount}>
        <Drawer.Overlay class="demo-overlay" data-testid={id('overlay')} />
        <Drawer.Content {...props.demo.content} class="demo-content" data-testid={id('content')}>
          <Drawer.Handle preventCycle={props.demo.preventCycle} data-testid={id('handle')} />
          <div class="demo-body" tabindex={props.demo.list ? 0 : undefined} data-testid={id('scroller')}>
            <Drawer.Title class="demo-title">{props.demo.heading}</Drawer.Title>
            <Drawer.Description class="demo-description">{props.demo.description}</Drawer.Description>
            <Show when={props.demo.noDrag}>
              <div data-vaul-no-drag="" data-testid={id('no-drag')}>
                Drag here to select text
              </div>
            </Show>
            <Show when={props.demo.list}>
              {(list) => (
                <ol class="demo-list">
                  <For each={list()}>{(item) => <li>{item}</li>}</For>
                </ol>
              )}
            </Show>
            <Show when={props.demo.onPress}>
              <button type="button" onClick={() => props.demo.onPress?.()} data-testid={id('action')}>
                Press
              </button>
            </Show>
            <Show when={props.demo.input}>
              <input class="demo-input" aria-label="Note" placeholder="Write a note" />
            </Show>
            <Show when={props.demo.nested}>{(nested) => <Example demo={nested()} prefix={id('nested-')} />}</Show>
          </div>
          <Drawer.Close class="demo-close" data-testid={id('close')}>
            Close
          </Drawer.Close>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

// A caller can edit a demo in place. Give each reactive spread a new object.
function snapshot(demo: Demo): Demo {
  return {
    ...demo,
    options: { ...demo.options },
    content: { ...demo.content },
    nested: demo.nested && snapshot(demo.nested),
  };
}

export const mount: Mount = (target, initial) => {
  const [demo, setDemo] = createSignal(snapshot(initial));
  const destroy = render(() => <Example demo={demo()} prefix="" />, target);
  return {
    update(next) {
      // Left to Solid's own scheduler, as in an app, rather than flushed.
      setDemo(snapshot(next));
    },
    destroy,
  };
};
