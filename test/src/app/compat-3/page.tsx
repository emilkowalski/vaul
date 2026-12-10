'use client';

import { useEffect, useRef, useState } from 'react';
import { Drawer } from 'vaul';

const name = (target: EventTarget | null) =>
  target instanceof Element ? target.getAttribute('data-testid') ?? target.tagName.toLowerCase() : String(target);

/** Contracts from the third review round: outside presses, insets, focus, shadow roots. */
export default function Page() {
  const [log, setLog] = useState<string[]>([]);
  const push = (entry: string) => setLog((current) => [...current, entry]);
  const pageButton = useRef<HTMLButtonElement>(null);
  const [mounted, setMounted] = useState(true);
  const [shadow, setShadow] = useState<ShadowRoot | null>(null);
  const [box, setBox] = useState<HTMLDivElement | null>(null);

  const [snap, setSnap] = useState<string | number | null>('200');
  const [mountOpen, setMountOpen] = useState(false);

  useEffect(() => {
    const host = document.getElementById('shadow-host')!;
    setShadow(host.shadowRoot ?? host.attachShadow({ mode: 'open' }));
    // A web component inside a drawer: a no-drag pad and a button in its own shadow root.
    if (!customElements.get('vaul-test-pad')) {
      customElements.define(
        'vaul-test-pad',
        class extends HTMLElement {
          connectedCallback() {
            if (this.shadowRoot) return;
            const root = this.attachShadow({ mode: 'open' });
            root.innerHTML =
              '<div data-testid="pad" style="height:120px;background:#eee">Pad</div><button data-testid="pad-button">Pad button</button>';
          }
        },
      );
    }
  }, []);

  return (
    <div className="min-h-screen bg-white p-8 flex flex-col gap-3 items-start">
      <ol data-testid="log" className="fixed top-2 right-2 text-xs font-mono">
        {log.map((entry, index) => (
          <li key={index}>{entry}</li>
        ))}
      </ol>
      <button data-testid="page-button" ref={pageButton}>
        Page button
      </button>

      {/* One outside press runs the callback once, with what was pressed as its target. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="press-trigger">Outside press</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay data-testid="press-overlay" className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            data-testid="press-content"
            className="bg-white h-[40vh] p-4"
            onPointerDownOutside={(event) => {
              push(`outside:${name(event.target)}`);
              event.preventDefault();
            }}
          >
            <Drawer.Title>Outside press</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Insets: anchored at zero, and inline. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="corner-trigger">Corner</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content data-testid="corner-content" className="fixed bottom-0 right-0 w-60 h-40 bg-white">
            <Drawer.Title>Corner</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
      <Drawer.Root>
        <Drawer.Trigger data-testid="inline-trigger">Inline inset</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="inline-content"
            style={{ position: 'fixed', bottom: 32, left: 0, right: 0, height: 160, background: 'white' }}
          >
            <Drawer.Title>Inline</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* A floating drawer with an animation inside, for resizes while open. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="animated-trigger">Animated</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content data-testid="animated-content" className="fixed bottom-4 left-4 right-4 h-40 bg-white">
            <Drawer.Title>Animated</Drawer.Title>
            <p data-testid="animated" style={{ animation: 'vaul-test-grow 10s linear forwards' }}>
              Growing
            </p>
            <style>{'@keyframes vaul-test-grow { from { opacity: 0.2 } to { opacity: 1 } }'}</style>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* A web component inside the drawer. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="component-trigger">Web component</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            data-testid="component-content"
            className="bg-white h-[60vh] p-4"
            onPointerDownOutside={() => push('component:outside')}
            onFocusOutside={() => push('component:focusOutside')}
          >
            <Drawer.Title>Web component</Drawer.Title>
            {/* @ts-expect-error A custom element. */}
            <vaul-test-pad data-vaul-no-drag="" />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Mounted open, with an onCloseAutoFocus that only observes (Strict Mode replays effects). */}
      <button data-testid="mount-open" onClick={() => setMountOpen(true)}>
        Mount open
      </button>
      {mountOpen ? (
        <Drawer.Root defaultOpen>
          <Drawer.Portal>
            <Drawer.Content
              data-testid="mounted-open-content"
              className="bg-white h-[30vh] p-4"
              onCloseAutoFocus={() => push('mountedOpen:closeAutoFocus')}
            >
              <Drawer.Title>Mounted open</Drawer.Title>
              <Drawer.Close data-testid="mounted-open-close">Close</Drawer.Close>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      ) : null}

      {/* v1's unitless snap points. */}
      <Drawer.Root snapPoints={['200', '400']} activeSnapPoint={snap} setActiveSnapPoint={setSnap}>
        <Drawer.Trigger data-testid="unitless-trigger">Unitless snap points</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content data-testid="unitless-content" className="fixed inset-x-0 bottom-0 h-full bg-white">
            <Drawer.Title>Unitless</Drawer.Title>
            <output data-testid="unitless-snap">{String(snap)}</output>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* A percentage inset. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="percent-trigger">Percent inset</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="percent-content"
            style={{ position: 'fixed', bottom: '10%', left: 0, right: 0, height: 120, background: 'white' }}
          >
            <Drawer.Title>Percent</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* autoFocus skips fields in a disabled fieldset; onOpenAutoFocus targets the content. */}
      <Drawer.Root autoFocus>
        <Drawer.Trigger data-testid="fieldset-trigger">Fieldset</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="fieldset-content"
            className="bg-white h-[40vh] p-4"
            onOpenAutoFocus={(event) => push(`openAutoFocus:${name(event.target)}`)}
          >
            <Drawer.Title>Fieldset</Drawer.Title>
            <fieldset disabled>
              <input aria-label="Disabled" />
            </fieldset>
            <input data-testid="fieldset-enabled" aria-label="Enabled" />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* autoFocus skips hidden fields. */}
      <Drawer.Root autoFocus>
        <Drawer.Trigger data-testid="autofocus-trigger">Autofocus</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content data-testid="autofocus-content" className="bg-white h-[40vh] p-4">
            <Drawer.Title>Autofocus</Drawer.Title>
            <button hidden>Hidden</button>
            <input data-testid="autofocus-visible" aria-label="Visible" />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* A non-modal drawer whose onOpenAutoFocus focuses the page. */}
      <Drawer.Root modal={false}>
        <Drawer.Trigger data-testid="page-focus-trigger">Page focus</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="page-focus-content"
            className="bg-white h-[30vh] p-4"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              pageButton.current?.focus();
            }}
          >
            <Drawer.Title>Page focus</Drawer.Title>
            <Drawer.Close data-testid="page-focus-close">Close</Drawer.Close>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Unmounted while open: onCloseAutoFocus still runs. */}
      {mounted ? (
        <Drawer.Root>
          <Drawer.Trigger data-testid="unmount-trigger">Unmount</Drawer.Trigger>
          <Drawer.Portal>
            <Drawer.Content
              data-testid="unmount-content"
              className="bg-white h-[30vh] p-4"
              onCloseAutoFocus={() => push('closeAutoFocus')}
            >
              <Drawer.Title>Unmount</Drawer.Title>
              <button data-testid="unmount-now" onClick={() => setMounted(false)}>
                Remove the drawer
              </button>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      ) : null}

      {/* A decorative handle still calls its onClick. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="handle-trigger">Handle</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content data-testid="handle-content" className="bg-white h-[30vh] p-4">
            <Drawer.Handle data-testid="handle" onClick={() => push('handle')} />
            <Drawer.Title>Handle</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Portal container={null} beats the root's container. */}
      <div ref={setBox} data-testid="box" />
      <Drawer.Root container={box}>
        <Drawer.Trigger data-testid="null-trigger">Null portal</Drawer.Trigger>
        <Drawer.Portal container={null}>
          <Drawer.Content data-testid="null-content" className="bg-white h-[30vh] p-4">
            <Drawer.Title>Null portal</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Presses inside a drawer in a shadow root are inside it. */}
      <div id="shadow-host" />
      <Drawer.Root handleOnly>
        <Drawer.Trigger data-testid="shadow-trigger">Shadow</Drawer.Trigger>
        <Drawer.Portal container={shadow}>
          <Drawer.Overlay style={{ position: 'fixed', inset: 0, background: 'rgb(0 0 0 / 0.4)' }} />
          <Drawer.Content
            data-testid="shadow-content"
            style={{ background: 'white', height: '50vh', padding: 16 }}
            onPointerDownOutside={() => push('shadow:outside')}
            onFocusOutside={() => push('shadow:focusOutside')}
          >
            <Drawer.Handle data-testid="shadow-handle" />
            <Drawer.Title>Shadow</Drawer.Title>
            <button data-testid="shadow-button">Inside</button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
}
