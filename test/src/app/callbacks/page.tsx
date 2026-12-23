'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Drawer } from 'vaul';

function Callbacks() {
  const params = useSearchParams();
  const handleOnly = params.get('handleOnly') === 'true';
  // With `?refuse=true`, the owner keeps the drawer open whatever it asks for.
  const refuse = params.get('refuse') === 'true';
  const [driver, setDriver] = useState<'pointer' | 'scroll-snap' | undefined>(
    params.has('switch') ? 'pointer' : params.has('native') ? 'scroll-snap' : undefined,
  );
  const [resized, setResized] = useState(false);
  const [open, setOpen] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const [lastDrag, setLastDrag] = useState<number | null>(null);
  const [dragTarget, setDragTarget] = useState('none');
  const [noDrag, setNoDrag] = useState(true);
  const push = (entry: string) => setLog((current) => [...current, entry]);

  return (
    <div className="min-h-screen bg-white p-8 flex flex-col gap-4 items-center justify-center">
      <ol data-testid="log" className="text-xs font-mono">
        {log.map((entry, index) => (
          <li key={index}>{entry}</li>
        ))}
      </ol>
      <div data-testid="last-drag">{lastDrag === null ? 'none' : lastDrag.toFixed(2)}</div>
      <div data-testid="drag-target">{dragTarget}</div>
      <Drawer.Root
        handleOnly={handleOnly}
        driver={driver}
        open={refuse ? true : open}
        onOpenChange={(next, details) => {
          push(`openChange:${next}:${details.reason}`);
          if (!next && params.has('cancel')) details.cancel();
          else if (!refuse) setOpen(next);
        }}
        onClose={() => push('close')}
        onAnimationEnd={(open) => push(`animationEnd:${open}`)}
        onDrag={(event, percentage) => {
          setLastDrag(percentage);
          setDragTarget(event.currentTarget.dataset.testid ?? 'unknown');
        }}
        onRelease={(_, open) => push(`release:${open}`)}
      >
        <Drawer.Trigger data-testid="trigger" className="border rounded-md px-4 py-2">
          Open Drawer
        </Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            style={resized ? { maxHeight: 280, minHeight: 60, overflowY: 'auto' } : undefined}
            data-testid="content"
            className="bg-white rounded-t-[10px] h-[70vh] flex flex-col p-4 gap-4"
          >
            <Drawer.Handle data-testid="handle" />
            <Drawer.Title className="font-medium">Callbacks</Drawer.Title>
            {params.has('owner') && (
              <button data-testid="owner-close" onClick={() => setOpen(false)}>
                Close from owner
              </button>
            )}
            {params.has('size') && (
              <button data-testid="resize" onClick={() => setResized(true)}>
                Resize
              </button>
            )}
            {params.has('switch') && (
              <button
                data-testid="switch-driver"
                onClick={() => setDriver(driver === 'pointer' ? 'scroll-snap' : 'pointer')}
              >
                Switch driver
              </button>
            )}
            <input
              data-testid="input"
              aria-label="Note"
              className="border rounded px-2 py-1"
              defaultValue="Drag from here"
            />
            <div
              data-testid="no-drag"
              data-vaul-no-drag={noDrag ? '' : undefined}
              className="h-24 bg-zinc-100 rounded grid place-items-center"
            >
              data-vaul-no-drag
            </div>
            <button data-testid="toggle-no-drag" onClick={() => setNoDrag((value) => !value)}>
              {noDrag ? 'Allow dragging above' : 'Block dragging above'}
            </button>
            <div data-testid="body" className="flex-1 bg-zinc-50 rounded grid place-items-center">
              Body
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
}

export default function Page() {
  return (
    <Suspense>
      <Callbacks />
    </Suspense>
  );
}
