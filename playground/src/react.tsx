import { useLayoutEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Drawer, type DialogProps } from 'vaul';
import type { Demo, Mount } from '@vaul/conformance';

function Late({ register }: { register: NonNullable<Demo['late']> }) {
  const [shown, show] = useState(false);
  useLayoutEffect(() => register(show), [register]);
  return shown ? <p data-testid="late">Late</p> : null;
}

function Fixture({ demo, prefix = '' }: { demo: Demo; prefix?: string }) {
  // React's drag event includes Vaul's legacy React pointer-event surface.
  const options = demo.options as unknown as DialogProps;
  return (
    <Drawer.Root {...options}>
      <Drawer.Trigger className="demo-trigger" data-testid={prefix + 'trigger'}>
        {demo.trigger}
      </Drawer.Trigger>
      {demo.late && <Late register={demo.late} />}
      <Drawer.Portal forceMount={demo.forceMount || undefined}>
        <Drawer.Overlay className="demo-overlay" data-testid={prefix + 'overlay'} />
        <Drawer.Content
          {...demo.content}
          forceMount={demo.content?.forceMount || undefined}
          className="demo-content"
          data-testid={prefix + 'content'}
        >
          <Drawer.Handle preventCycle={demo.preventCycle} data-testid={prefix + 'handle'} />
          <div className="demo-body" tabIndex={demo.list ? 0 : undefined} data-testid={prefix + 'scroller'}>
            <Drawer.Title className="demo-title">{demo.heading}</Drawer.Title>
            <Drawer.Description className="demo-description">{demo.description}</Drawer.Description>
            {demo.noDrag && (
              <div data-vaul-no-drag="" data-testid={prefix + 'no-drag'}>
                Drag here to select text
              </div>
            )}
            {demo.list && (
              <ol className="demo-list">
                {demo.list.map((text, i) => (
                  <li key={i}>{text}</li>
                ))}
              </ol>
            )}
            {demo.onPress && (
              <button type="button" onClick={demo.onPress} data-testid={prefix + 'action'}>
                Press
              </button>
            )}
            {demo.input && <input className="demo-input" aria-label="Note" placeholder="Write a note" />}
            {demo.nested && <Fixture demo={demo.nested} prefix={prefix + 'nested-'} />}
          </div>
          <Drawer.Close className="demo-close" data-testid={prefix + 'close'}>
            Close
          </Drawer.Close>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

export const mount: Mount = (target, demo) => {
  const root = createRoot(target);
  const update = (next: Demo) => root.render(<Fixture demo={next} />);
  update(demo);
  return { update, destroy: () => root.unmount() };
};
