'use client';

import { Drawer } from 'vaul';

const button = 'rounded-full bg-neutral-900 px-4 py-2 text-sm font-medium text-white';
const lines = Array.from({ length: 40 }, (_, index) => `Line ${index + 1}`);

/** The shapes that scroll differently on a touch screen: one that floats beside a page that stays
 * usable, one with a scroll area of its own, and one from the side. */
export default function Page() {
  return (
    <main className="flex min-h-dvh flex-col items-start gap-4 p-8 pt-32" data-vaul-drawer-wrapper="">
      <Drawer.Root direction="top" modal={false} driver="auto">
        <Drawer.Trigger className={button}>Notice</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Content className="fixed inset-x-0 top-0 mx-auto mt-3 w-[min(480px,100%-24px)] rounded-2xl bg-white p-4 shadow-lg">
            <Drawer.Title>Saved</Drawer.Title>
            <Drawer.Description>The page behind can still be used.</Drawer.Description>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
      <Drawer.Root>
        <Drawer.Trigger className={button}>Scrollable</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content className="fixed inset-x-0 bottom-0 flex h-[85dvh] flex-col rounded-t-2xl bg-white">
            <Drawer.Title className="p-4">Scrollable</Drawer.Title>
            <div className="min-h-0 flex-1 overflow-y-auto px-4" data-testid="list">
              {lines.map((line) => (
                <p key={line} className="py-3">
                  {line}
                </p>
              ))}
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
      <Drawer.Root direction="right">
        <Drawer.Trigger className={button}>Side</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content className="fixed inset-y-0 right-0 flex w-full flex-col bg-white">
            <Drawer.Title className="p-4">Side</Drawer.Title>
            <div className="min-h-0 flex-1 overflow-y-auto px-4" data-testid="list">
              {lines.map((line) => (
                <p key={line} className="py-3">
                  {line}
                </p>
              ))}
            </div>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </main>
  );
}
