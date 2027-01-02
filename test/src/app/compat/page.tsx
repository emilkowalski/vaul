'use client';

import { useCallback, useState } from 'react';
import { toast, Toaster } from 'sonner';
import { Drawer } from 'vaul';

/** v1 and Radix contracts that apps rely on. */
export default function Page() {
  const [log, setLog] = useState<string[]>([]);
  const push = (entry: string) => setLog((current) => [...current, entry]);
  const [submits, setSubmits] = useState(0);
  const [behind, setBehind] = useState(0);
  const [toastClicks, setToastClicks] = useState(0);
  const [, rerender] = useState(0);
  const countRefCalls = useCallback(() => {
    (window as unknown as { refCalls: number }).refCalls =
      ((window as unknown as { refCalls?: number }).refCalls ?? 0) + 1;
  }, []);

  return (
    <div className="min-h-screen bg-white p-8 flex flex-col gap-4 items-center justify-center">
      <ol data-testid="log" className="fixed top-2 right-2 text-xs font-mono">
        {log.map((entry, index) => (
          <li key={index}>{entry}</li>
        ))}
      </ol>
      <button data-testid="behind" onClick={() => setBehind((count) => count + 1)}>
        Behind {behind}
      </button>

      {/* A toaster in the app's layout, mounted before any drawer opens, shaped like Sonner's. */}
      <section aria-label="Notifications">
        <ol data-sonner-toaster="" className="fixed bottom-4 right-4 flex flex-col gap-2 list-none">
          <li>
            <button data-testid="toast" onClick={() => setToastClicks((count) => count + 1)}>
              Toast {toastClicks}
            </button>
          </li>
        </ol>
      </section>
      <Toaster position="top-center" />

      {/* A drawer inside a form: its fields shouldn't belong to the form, as with v1's portal. */}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmits((count) => count + 1);
        }}
      >
        <div data-testid="submits">Submits {submits}</div>
        <Drawer.Root>
          <Drawer.Trigger data-testid="form-trigger" type="button">
            Drawer in a form
          </Drawer.Trigger>
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 bg-black/40" />
            <Drawer.Content data-testid="form-content" className="bg-white h-[50vh] p-4">
              <Drawer.Title>In a form</Drawer.Title>
              <input data-testid="form-input" aria-label="Name" />
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      </form>

      {/* `forceMount` on the portal keeps the content, and its state, while closed. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="mounted-trigger">Force mounted</Drawer.Trigger>
        <Drawer.Portal forceMount>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content data-testid="mounted-content" className="bg-white h-[50vh] p-4">
            <Drawer.Title>Force mounted</Drawer.Title>
            <input data-testid="mounted-input" aria-label="Draft" />
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Radix callbacks. */}
      <Drawer.Root dismissible={false}>
        <Drawer.Trigger data-testid="locked-trigger">Not dismissible</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            data-testid="locked-content"
            className="bg-white h-[50vh] p-4"
            onEscapeKeyDown={() => push('escape')}
            onPointerDownOutside={() => push('pointerDownOutside')}
          >
            <Drawer.Title>Not dismissible</Drawer.Title>
            <Drawer.Close data-testid="locked-close">Close</Drawer.Close>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      <Drawer.Root>
        <Drawer.Trigger data-testid="focus-trigger">Keeps focus on close</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            data-testid="focus-content"
            className="bg-white h-[50vh] p-4"
            onCloseAutoFocus={(event) => {
              push('closeAutoFocus');
              event.preventDefault();
            }}
          >
            <Drawer.Title>Keeps focus</Drawer.Title>
            <Drawer.Close data-testid="focus-close">Close</Drawer.Close>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* Callbacks that only observe shouldn't change where focus goes, or how refs attach. */}
      <Drawer.Root>
        <Drawer.Trigger data-testid="observe-trigger">Observed</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay forceMount className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            data-testid="observe-content"
            className="bg-white h-[50vh] p-4"
            onOpenAutoFocus={() => push('openAutoFocus')}
            ref={countRefCalls}
          >
            <Drawer.Title>Observed</Drawer.Title>
            <input data-testid="observe-input" aria-label="Search" />
            <button data-testid="observe-rerender" onClick={() => rerender((count) => count + 1)}>
              Re-render
            </button>
            <button
              data-testid="observe-toast"
              onClick={() =>
                toast('Saved', { action: { label: 'Undo', onClick: () => push('undo') }, duration: 60_000 })
              }
            >
              Show a toast
            </button>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>

      {/* A non-modal drawer without snap points, with a full-screen overlay as in v1 docs. */}
      <Drawer.Root modal={false}>
        <Drawer.Trigger data-testid="nonmodal-trigger">Non-modal</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay data-testid="nonmodal-overlay" className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            data-testid="nonmodal-content"
            className="bg-white h-[40vh] p-4"
            onPointerDownOutside={() => push('nonmodal:pointerDownOutside')}
            onInteractOutside={() => push('nonmodal:interactOutside')}
          >
            <Drawer.Title>Non-modal</Drawer.Title>
            <Drawer.Close data-testid="nonmodal-close">Close</Drawer.Close>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
}
