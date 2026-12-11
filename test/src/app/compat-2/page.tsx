'use client';

import { useEffect, useRef, useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Drawer } from 'vaul';

/** More v1 and Radix contracts: placement, containers, focus callbacks and the scaled wrapper. */
export default function Page() {
  const [log, setLog] = useState<string[]>([]);
  const push = (entry: string) => setLog((current) => [...current, entry]);
  const outsideRef = useRef<HTMLButtonElement>(null);
  const [controlled, setControlled] = useState(false);
  const [shadow, setShadow] = useState<ShadowRoot | null>(null);
  const [rootBox, setRootBox] = useState<HTMLDivElement | null>(null);
  const [portalBox, setPortalBox] = useState<HTMLDivElement | null>(null);
  const [wrapper, setWrapper] = useState(false);

  useEffect(() => {
    const host = document.getElementById('shadow-host')!;
    setShadow(host.shadowRoot ?? host.attachShadow({ mode: 'open' }));
  }, []);

  const body = (
    <div className="min-h-screen bg-white p-8 flex flex-col gap-3 items-start">
      <ol data-testid="log" className="fixed top-2 right-2 text-xs font-mono">
        {log.map((entry, index) => (
          <li key={index}>{entry}</li>
        ))}
      </ol>
      <button data-testid="outside" ref={outsideRef}>
        Outside
      </button>

      {/* A floating drawer, placed by its own insets as in v1. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="floating-trigger">Floating</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            data-testid="floating-content"
            className="fixed bottom-8 right-8 w-[240px] h-[200px] bg-white rounded-xl p-4"
          >
            <Drawer.Title>Floating</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* v1's documented floating side drawer. */}
      <Drawer.Root direction="right">
        <Drawer.Trigger data-testid="side-trigger">Side</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            data-testid="side-content"
            className="right-2 top-2 bottom-2 fixed z-10 outline-none w-[310px] flex bg-white rounded-[16px]"
          >
            <Drawer.Title>Side</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* A hover tooltip inside a drawer. */}
      <Tooltip.Provider delayDuration={0}>
        <Drawer.Root>
          <Drawer.Trigger data-testid="tooltip-trigger">Tooltip</Drawer.Trigger>
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 bg-black/40" />
            <Drawer.Content data-testid="tooltip-content" className="bg-white h-[50vh] p-4">
              <Drawer.Title>Tooltip</Drawer.Title>
              {/* Takes the focus on open, so only hovering opens the tooltip. */}
              <button>First</button>
              <Tooltip.Root>
                <Tooltip.Trigger data-testid="tooltip-anchor">Hover me</Tooltip.Trigger>
                <Tooltip.Portal>
                  <Tooltip.Content
                    data-testid="tooltip"
                    sideOffset={4}
                    className="bg-black text-white px-2 py-1 rounded"
                  >
                    Hello
                  </Tooltip.Content>
                </Tooltip.Portal>
              </Tooltip.Root>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      </Tooltip.Provider>

      {/* container={null} means <body>, so a drawer in a form stays out of it. */}
      <form data-testid="null-form">
        <Drawer.Root>
          <Drawer.Trigger data-testid="null-trigger" type="button">
            Null container
          </Drawer.Trigger>
          <Drawer.Portal container={null}>
            <Drawer.Content data-testid="null-content" className="bg-white h-[40vh] p-4">
              <Drawer.Title>Null container</Drawer.Title>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      </form>

      {/* Focus chosen by the callbacks. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="focus-trigger">Focus callbacks</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            data-testid="focus-content"
            className="bg-white h-[50vh] p-4"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              document.querySelector<HTMLInputElement>('[data-testid=focus-second]')?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              outsideRef.current?.focus();
            }}
          >
            <Drawer.Title>Focus callbacks</Drawer.Title>
            <input data-testid="focus-first" aria-label="First" />
            <input data-testid="focus-second" aria-label="Second" />
            <Drawer.Close data-testid="focus-close">Close</Drawer.Close>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* onCloseAutoFocus on a controlled drawer: refused requests don't close it; the owner does. */}
      <button data-testid="controlled-open" onClick={() => setControlled(true)}>
        Open controlled
      </button>
      <Drawer.Root open={controlled} onOpenChange={() => push('request')}>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            data-testid="controlled-content"
            className="bg-white h-[50vh] p-4"
            onCloseAutoFocus={() => push('closeAutoFocus')}
          >
            <Drawer.Title>Controlled</Drawer.Title>
            <button data-testid="controlled-close" onClick={() => setControlled(false)}>
              Close from the owner
            </button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* A shadow root as the portal container, and a portal container overriding the root's. */}
      <div id="shadow-host" />
      <Drawer.Root>
        <Drawer.Trigger data-testid="shadow-trigger">In a shadow root</Drawer.Trigger>
        <Drawer.Portal container={shadow}>
          <Drawer.Overlay
            data-testid="shadow-overlay"
            style={{ position: 'fixed', inset: 0, background: 'rgb(0 0 0 / 0.4)' }}
          />
          <Drawer.Content data-testid="shadow-content" style={{ background: 'white', height: '40vh', padding: 16 }}>
            <Drawer.Handle data-testid="shadow-handle" />
            <Drawer.Title>Shadow</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
      <div ref={setRootBox} data-testid="root-box" />
      <div ref={setPortalBox} data-testid="portal-box" />
      <Drawer.Root container={rootBox}>
        <Drawer.Trigger data-testid="boxes-trigger">Two containers</Drawer.Trigger>
        <Drawer.Portal container={portalBox}>
          <Drawer.Content data-testid="boxes-content" className="bg-white h-[40vh] p-4">
            <Drawer.Title>Portal container wins</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* A scaled wrapper that mounts after the drawer's root. */}
      <button data-testid="mount-wrapper" onClick={() => setWrapper(true)}>
        Mount wrapper
      </button>
      <Drawer.Root shouldScaleBackground>
        <Drawer.Trigger data-testid="scale-trigger">Scale</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content data-testid="scale-content" className="bg-white h-[50vh] p-4">
            <Drawer.Title>Scale</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );

  return (
    <>
      {body}
      {wrapper ? (
        <div data-vaul-drawer-wrapper="" data-testid="wrapper" className="bg-white h-20">
          Wrapper
        </div>
      ) : null}
    </>
  );
}
