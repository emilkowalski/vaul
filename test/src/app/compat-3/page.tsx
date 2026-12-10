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

  useEffect(() => {
    const host = document.getElementById('shadow-host')!;
    setShadow(host.shadowRoot ?? host.attachShadow({ mode: 'open' }));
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
