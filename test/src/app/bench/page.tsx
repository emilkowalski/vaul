'use client';

import * as React from 'react';
import { Drawer } from 'vaul';
import {
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
  Drawer as ShadcnDrawer,
} from '@/components/drawer';

/**
 * The page `scripts/bench.mjs` measures. Query parameters pick the scenario:
 *
 * - `heavy`: thousands of page elements behind the drawer, a clock that changes every frame, and
 *   the page in a `[data-vaul-drawer-wrapper]`. Issue #475 was about this kind of page.
 * - `scale`: `shouldScaleBackground` on the drawer.
 * - `closed=N`: N closed shadcn/ui drawers on the page, like a table with a drawer per row. They
 *   mount when `#mount` is pressed, so their cost can be measured on its own.
 * - `retained`: leave the closed drawers mounted so form state survives.
 * - `rows=N`: rows inside the drawer.
 */
export default function Bench() {
  const params = React.useMemo(
    () => (typeof window === 'undefined' ? new URLSearchParams() : new URLSearchParams(window.location.search)),
    [],
  );
  const heavy = params.has('heavy');
  const scale = params.has('scale');
  const closed = Number(params.get('closed') ?? 0);
  const rows = Number(params.get('rows') ?? 12);
  const [ready, setReady] = React.useState(false);
  const [mounted, setMounted] = React.useState(false);
  React.useEffect(() => setReady(true), []);
  if (!ready) return null;

  const page = (
    <div data-vaul-drawer-wrapper="" className="min-h-screen bg-white">
      <header className="sticky top-0 z-10 flex items-center gap-3 border-b bg-white/90 p-4">
        <Drawer.Root shouldScaleBackground={scale}>
          <Drawer.Trigger data-testid="trigger" className="rounded-md border px-4 py-2">
            Open
          </Drawer.Trigger>
          <Drawer.Portal>
            <Drawer.Overlay className="fixed inset-0 bg-black/40" />
            <Drawer.Content
              data-testid="content"
              className="fixed bottom-0 left-0 right-0 mt-24 flex h-fit max-h-[85%] flex-col rounded-t-[10px] bg-zinc-100"
            >
              <div className="flex-1 overflow-y-auto rounded-t-[10px] bg-white p-4">
                <Drawer.Handle data-testid="handle" className="mb-6" />
                <Drawer.Title className="mb-2 font-medium">A drawer</Drawer.Title>
                <Drawer.Description className="mb-4 text-zinc-600">Measured by scripts/bench.mjs.</Drawer.Description>
                {Array.from({ length: rows }, (_, index) => (
                  <p key={index} className="border-b border-zinc-100 py-2 text-sm text-zinc-600">
                    Row {index + 1}: drawers are a common pattern on phones.
                  </p>
                ))}
                <Drawer.Close data-testid="close" className="mt-4 w-full rounded-md bg-black py-2 text-white">
                  Close
                </Drawer.Close>
              </div>
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
        <button id="mount" className="rounded-md border px-4 py-2" onClick={() => setMounted(true)}>
          Mount {closed} drawers
        </button>
        {heavy ? <Clock /> : null}
      </header>
      {mounted ? <ClosedDrawers count={closed} retained={params.has('retained')} /> : null}
      {heavy ? <HeavyPage /> : null}
    </div>
  );
  return page;
}

/** Changes the page every frame, like a ticker, a video overlay or a chat that streams. */
function Clock() {
  const ref = React.useRef<HTMLSpanElement>(null);
  React.useEffect(() => {
    let frame = 0;
    const tick = () => {
      if (ref.current) ref.current.textContent = (performance.now() / 1000).toFixed(2);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, []);
  return <span ref={ref} className="tabular-nums text-sm text-zinc-500" />;
}

function HeavyPage() {
  return (
    <main className="grid grid-cols-2 gap-3 p-4">
      {Array.from({ length: 1500 }, (_, index) => (
        <article key={index} className="rounded-lg border bg-white p-3 shadow-sm">
          <h3 className="text-sm font-medium">Card {index + 1}</h3>
          <p className="text-xs text-zinc-500">
            Some text that wraps across a couple of lines, <strong>with emphasis</strong> and{' '}
            <a href="#" className="underline">
              a link
            </a>
            .
          </p>
          <div className="mt-2 flex gap-1">
            <span className="rounded bg-zinc-100 px-1 text-xs">tag</span>
            <span className="rounded bg-zinc-100 px-1 text-xs">another</span>
          </div>
        </article>
      ))}
    </main>
  );
}

function ClosedDrawers({ count, retained }: { count: number; retained: boolean }) {
  return (
    <ul className="grid gap-1 p-4">
      {Array.from({ length: count }, (_, index) => (
        <li key={index} className="flex items-center justify-between border-b py-1 text-sm">
          Item {index + 1}
          <ShadcnDrawer>
            <DrawerTrigger asChild>
              <button className="rounded border px-2">Edit</button>
            </DrawerTrigger>
            <DrawerContent forceMount={retained || undefined}>
              <DrawerHeader>
                <DrawerTitle>Item {index + 1}</DrawerTitle>
                <DrawerDescription>Edit it.</DrawerDescription>
              </DrawerHeader>
              <DrawerFooter>
                <DrawerClose asChild>
                  <button className="rounded border py-2">Cancel</button>
                </DrawerClose>
              </DrawerFooter>
            </DrawerContent>
          </ShadcnDrawer>
        </li>
      ))}
    </ul>
  );
}
