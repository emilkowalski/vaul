'use client';

import * as AlertDialog from '@radix-ui/react-alert-dialog';
import * as Popover from '@radix-ui/react-popover';
import * as Select from '@radix-ui/react-select';
import { useState } from 'react';
import { Drawer } from 'vaul';

export default function Page() {
  const [fruit, setFruit] = useState('apple');
  const [nextOpen, setNextOpen] = useState(false);
  const [clicks, setClicks] = useState(0);
  return (
    <div className="min-h-screen bg-white p-8 flex justify-center items-center">
      <Popover.Root open={nextOpen} onOpenChange={setNextOpen}>
        <Popover.Anchor />
        <Popover.Portal>
          <Popover.Content aria-label="Next step" className="bg-white p-3">
            <Popover.Close>Finish</Popover.Close>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      <Drawer.Root>
        <Drawer.Trigger data-testid="trigger">Open Drawer</Drawer.Trigger>
        <Drawer.Portal>
          <Drawer.Overlay className="fixed inset-0 bg-black/40" />
          <Drawer.Content
            data-testid="content"
            className="bg-white rounded-t-[10px] p-6 min-h-[60vh] max-h-[90vh] overflow-y-auto fixed bottom-0 inset-x-0"
          >
            <Drawer.Handle />
            <Drawer.Title className="font-medium my-4">Third-party portals</Drawer.Title>
            <div data-testid="fruit-value">{fruit}</div>
            <Select.Root value={fruit} onValueChange={setFruit}>
              <Select.Trigger aria-label="Fruit" data-testid="select-trigger" className="border rounded px-3 py-1">
                <Select.Value />
              </Select.Trigger>
              <Select.Portal>
                <Select.Content
                  data-testid="select-content"
                  position="popper"
                  sideOffset={4}
                  className="bg-white border rounded shadow-lg z-50"
                >
                  <Select.Viewport className="p-1">
                    {['apple', 'banana', 'cherry'].map((value) => (
                      <Select.Item
                        key={value}
                        value={value}
                        data-testid={`option-${value}`}
                        className="px-3 py-1 outline-none data-[highlighted]:bg-zinc-100"
                      >
                        <Select.ItemText>{value}</Select.ItemText>
                      </Select.Item>
                    ))}
                  </Select.Viewport>
                </Select.Content>
              </Select.Portal>
            </Select.Root>
            <div className="mt-4">
              <Popover.Root>
                <Popover.Trigger data-testid="popover-trigger" className="border rounded px-3 py-1">
                  Popover
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    aria-label="Click counter"
                    data-testid="popover-content"
                    sideOffset={4}
                    className="bg-white border rounded shadow-lg p-3 z-50"
                  >
                    <button data-testid="popover-button" onClick={() => setClicks((c) => c + 1)}>
                      Clicked {clicks}
                    </button>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
            </div>
            <div className="mt-4">
              <AlertDialog.Root>
                <AlertDialog.Trigger data-testid="alert-trigger" className="border rounded px-3 py-1">
                  Delete
                </AlertDialog.Trigger>
                <AlertDialog.Portal>
                  <AlertDialog.Overlay data-testid="alert-overlay" className="fixed inset-0 bg-black/50" />
                  <AlertDialog.Content
                    data-testid="alert-content"
                    className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white rounded-lg p-6 w-[320px]"
                  >
                    <AlertDialog.Title>Delete everything?</AlertDialog.Title>
                    <AlertDialog.Description className="text-zinc-600 text-sm">
                      This can&apos;t be undone.
                    </AlertDialog.Description>
                    <div className="flex gap-2 mt-4">
                      <AlertDialog.Cancel data-testid="alert-cancel">Cancel</AlertDialog.Cancel>
                      <AlertDialog.Action data-testid="alert-action" onClick={() => setClicks((c) => c + 100)}>
                        Delete
                      </AlertDialog.Action>
                    </div>
                  </AlertDialog.Content>
                </AlertDialog.Portal>
              </AlertDialog.Root>
            </div>
            <Drawer.Close onClick={() => setNextOpen(true)}>Continue in popover</Drawer.Close>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
}
