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
  const [percentBox, setPercentBox] = useState<HTMLDivElement | null>(null);

  const [snap, setSnap] = useState<string | number | null>('200');
  const [mountOpen, setMountOpen] = useState(false);
  const [contentShown, setContentShown] = useState(true);
  const [percentBoxHeight, setPercentBoxHeight] = useState(400);
  const [focusShadow, setFocusShadow] = useState<ShadowRoot | null>(null);

  useEffect(() => {
    const host = document.getElementById('shadow-host')!;
    setShadow(host.shadowRoot ?? host.attachShadow({ mode: 'open' }));
    const focusHost = document.getElementById('focus-shadow-host')!;
    setFocusShadow(focusHost.shadowRoot ?? focusHost.attachShadow({ mode: 'open' }));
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
            onOpenAutoFocus={(event) => {
              // Picks the button inside the web component's shadow root.
              event.preventDefault();
              const pad = (event.target as HTMLElement).querySelector('vaul-test-pad');
              pad?.shadowRoot?.querySelector<HTMLElement>('[data-testid=pad-button]')?.focus();
            }}
            onCloseAutoFocus={() => push('component:close')}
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

      {/* A percentage inset inside a container is a share of the container. */}
      <div
        ref={setPercentBox}
        data-testid="percent-box"
        style={{
          position: 'relative',
          width: 300,
          height: percentBoxHeight,
          overflow: 'hidden',
          outline: '1px solid #ccc',
        }}
      />
      <Drawer.Root container={percentBox}>
        <Drawer.Trigger data-testid="percent-box-trigger">Percent inset in a container</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="percent-box-content"
            style={{ position: 'absolute', bottom: '10%', left: 0, right: 0, height: 80, background: 'white' }}
          >
            <Drawer.Title>Percent in a box</Drawer.Title>
            <button data-testid="percent-box-shrink" onClick={() => setPercentBoxHeight(250)}>
              Shrink
            </button>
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

      {/* autoFocus skips hidden fields and inert subtrees. */}
      <Drawer.Root autoFocus>
        <Drawer.Trigger data-testid="autofocus-trigger">Autofocus</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content data-testid="autofocus-content" className="bg-white h-[40vh] p-4">
            <Drawer.Title>Autofocus</Drawer.Title>
            <button hidden>Hidden</button>
            <div inert>
              <button>Inactive</button>
            </div>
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

      {/* Styles written against the content's id still place it. */}
      <style>{`#id-float { position: fixed; bottom: 40px; right: 40px; width: 240px; height: 120px; background: white; }`}</style>
      <Drawer.Root>
        <Drawer.Trigger data-testid="id-trigger">Id styles</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content id="id-float" data-testid="id-content">
            <Drawer.Title>Id styles</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* A percentage inside calc(). */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="calc-trigger">Calc inset</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="calc-content"
            style={{
              position: 'fixed',
              bottom: 'calc(10% + 24px)',
              left: 0,
              right: 0,
              height: 80,
              background: 'white',
            }}
          >
            <Drawer.Title>Calc</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Only the content is removed while open; the trigger stays. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="content-off-trigger">Remove content</Drawer.Trigger>
        <Drawer.Portal>
          {contentShown ? (
            <Drawer.Content
              data-testid="content-off-content"
              className="bg-white h-[30vh] p-4"
              onCloseAutoFocus={(event) => push(`contentOff:${name(event.target)}`)}
            >
              <Drawer.Title>Remove content</Drawer.Title>
              <button data-testid="content-off-now" onClick={() => setContentShown(false)}>
                Remove
              </button>
            </Drawer.Content>
          ) : null}
        </Drawer.Portal>
      </Drawer.Root>

      {/* A quote in the content's id. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="quote-trigger">Quoted id</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            id={'sheet"quote'}
            data-testid="quote-content"
            className="bg-white h-[30vh] p-4"
            onCloseAutoFocus={() => push('quote:close')}
          >
            <Drawer.Title>Quoted id</Drawer.Title>
            <Drawer.Close data-testid="quote-close">Close</Drawer.Close>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* In a shadow root, onOpenAutoFocus can pick a control, and closing returns focus. */}
      <div id="focus-shadow-host" />
      <Drawer.Root>
        <Drawer.Trigger data-testid="focus-shadow-trigger">Shadow focus</Drawer.Trigger>
        <Drawer.Portal container={focusShadow}>
          <Drawer.Content
            data-testid="focus-shadow-content"
            style={{ background: 'white', height: '30vh', padding: 16 }}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              (event.target as HTMLElement).querySelector<HTMLElement>('[data-testid=focus-shadow-pick]')?.focus();
            }}
            onCloseAutoFocus={() => push('focusShadow:close')}
          >
            <Drawer.Title>Shadow focus</Drawer.Title>
            <button>First</button>
            <button data-testid="focus-shadow-pick">Pick</button>
            <Drawer.Close data-testid="focus-shadow-close">Close</Drawer.Close>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Centered between its insets with auto margins. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="centered-trigger">Centered</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="centered-content"
            style={{
              position: 'fixed',
              left: 48,
              right: 48,
              bottom: 0,
              width: 240,
              height: 120,
              marginInline: 'auto',
              background: 'white',
            }}
          >
            <Drawer.Title>Centered</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Sized by its top and bottom insets. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="span-trigger">Spans insets</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="span-content"
            style={{ position: 'fixed', top: 40, bottom: 40, left: 0, right: 0, background: 'white' }}
          >
            <Drawer.Title>Spans insets</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Centered with auto margins and a max width, but no width of its own. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="max-centered-trigger">Centered, max width</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="max-centered-content"
            className="fixed bottom-4 inset-x-4 mx-auto max-w-md bg-white p-4"
          >
            <Drawer.Title>Hi</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Sized by its insets, with content taller than the space that scrolls inside it. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="span-scroll-trigger">Spans insets, scrolls</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="span-scroll-content"
            className="fixed inset-x-0 inset-y-[40px] flex flex-col bg-white"
          >
            <Drawer.Title>Spans and scrolls</Drawer.Title>
            <div data-testid="span-scroll-area" className="min-h-0 flex-1 overflow-y-auto">
              <div style={{ height: 1500 }}>Tall</div>
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Centered with content-box sizing and padding. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="content-box-trigger">Centered, content-box</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="content-box-content"
            style={{
              position: 'fixed',
              left: 16,
              right: 16,
              bottom: 0,
              marginInline: 'auto',
              maxWidth: 448,
              padding: 16,
              boxSizing: 'content-box',
              background: 'white',
            }}
          >
            <Drawer.Title>Content box</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Fields, without autoFocus: opening focuses the drawer, not the first field. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="no-autofocus-trigger">No autoFocus</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content data-testid="no-autofocus-content" className="bg-white h-[30vh] p-4">
            <Drawer.Title>No autoFocus</Drawer.Title>
            <input data-testid="no-autofocus-input" />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* m-auto: auto margins along its own axis still leave it against its edge. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="m-auto-trigger">m-auto</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="m-auto-content"
            className="fixed inset-x-0 bottom-0 m-auto max-w-md bg-white p-4"
          >
            <Drawer.Title>m-auto</Drawer.Title>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Non-modal, with no focus handlers: Escape still closes it. */}
      <Drawer.Root modal={false}>
        <Drawer.Trigger data-testid="nonmodal-keep-trigger">Non-modal keeps focus</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content data-testid="nonmodal-keep-content" className="bg-white h-[30vh] p-4">
            <Drawer.Title>Non-modal</Drawer.Title>
            <input data-testid="nonmodal-keep-input" />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* React's own autoFocus on a field, without Root's autoFocus. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="react-autofocus-trigger">React autoFocus</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content data-testid="react-autofocus-content" className="bg-white h-[30vh] p-4">
            <Drawer.Title>React autoFocus</Drawer.Title>
            <input data-testid="react-autofocus-input" autoFocus defaultValue="preset query" />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
      <Drawer.Root>
        <Drawer.Trigger data-testid="email-autofocus-trigger">React autoFocus, email</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content data-testid="email-autofocus-content" className="bg-white h-[30vh] p-4">
            <Drawer.Title>React autoFocus, email</Drawer.Title>
            <input data-testid="email-autofocus-input" type="email" autoFocus defaultValue="foo@example.com" />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* onOpenAutoFocus focuses a filled field and selects its text a moment later. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="deferred-select-trigger">Deferred select</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content
            data-testid="deferred-select-content"
            className="bg-white h-[30vh] p-4"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              const input = (event.target as HTMLElement).querySelector<HTMLInputElement>(
                '[data-testid=deferred-select-input]',
              )!;
              input.focus();
              queueMicrotask(() => input.select());
            }}
          >
            <Drawer.Title>Deferred select</Drawer.Title>
            <input data-testid="deferred-select-input" type="email" defaultValue="foo@example.com" />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
}
