'use client';

import { useSearchParams } from 'next/navigation';
import { Suspense, useState } from 'react';
import { Drawer } from 'vaul';

function Callbacks() {
  const params = useSearchParams();
  const handleOnly = params.get('handleOnly') === 'true';
  const [log, setLog] = useState<string[]>([]);
  const [lastDrag, setLastDrag] = useState<number | null>(null);
  const push = (entry: string) => setLog((current) => [...current, entry]);

  return (
    <div className="min-h-screen bg-white p-8 flex flex-col gap-4 items-center justify-center">
      <ol data-testid="log" className="text-xs font-mono">
        {log.map((entry, index) => (
          <li key={index}>{entry}</li>
        ))}
      </ol>
      <div data-testid="last-drag">{lastDrag === null ? 'none' : lastDrag.toFixed(2)}</div>
      <Drawer.Root
        handleOnly={handleOnly}
        onOpenChange={(open, details) => push(`openChange:${open}:${details.reason}`)}
        onClose={() => push('close')}
        onAnimationEnd={(open) => push(`animationEnd:${open}`)}
        onDrag={(_, percentage) => setLastDrag(percentage)}
        onRelease={(_, open) => push(`release:${open}`)}
      >
        <Drawer.Trigger data-testid="trigger" className="border rounded-md px-4 py-2">
          Open Drawer
        </Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content data-testid="content" className="bg-white rounded-t-[10px] h-[70vh] flex flex-col p-4 gap-4">
            <Drawer.Handle data-testid="handle" />
            <Drawer.Title className="font-medium">Callbacks</Drawer.Title>
            <input
              data-testid="input"
              aria-label="Note"
              className="border rounded px-2 py-1"
              defaultValue="Drag from here"
            />
            <div
              data-testid="no-drag"
              data-vaul-no-drag=""
              className="h-24 bg-zinc-100 rounded grid place-items-center"
            >
              data-vaul-no-drag
            </div>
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
