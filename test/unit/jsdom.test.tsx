// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { Drawer } from '../../src/index';

afterEach(cleanup);

function Example(props: React.ComponentProps<typeof Drawer.Root>) {
  return (
    <Drawer.Root {...props}>
      <Drawer.Trigger>Open</Drawer.Trigger>
      <Drawer.Portal>
        <Drawer.Overlay />
        <Drawer.Content>
          <Drawer.Handle />
          <Drawer.Title>Title</Drawer.Title>
          <Drawer.Description>Description</Drawer.Description>
          <Drawer.Close>Close</Drawer.Close>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

test('renders closed without errors', () => {
  render(<Example />);
  expect(screen.getByRole('button', { name: 'Open' })).toBeTruthy();
  expect(screen.queryByText('Title')).toBeNull();
});

test('opens from the trigger and closes from Close', async () => {
  render(<Example />);
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Open' })));
  expect(screen.getByText('Title')).toBeTruthy();
  expect(screen.getByRole('dialog', { hidden: true })).toBeTruthy();
  await act(async () => fireEvent.click(screen.getByText('Close')));
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.queryByText('Title')).toBeNull();
});

test('renders open by default', () => {
  render(<Example defaultOpen />);
  expect(screen.getByText('Description')).toBeTruthy();
});

test('renders with snap points', () => {
  render(<Example open snapPoints={['148px', 1]} activeSnapPoint="148px" setActiveSnapPoint={() => {}} />);
  expect(screen.getByText('Title')).toBeTruthy();
});

test('switches modality on a mounted drawer without changing hook order', () => {
  const { rerender } = render(<Example open />);
  rerender(<Example open modal={false} />);
  expect(document.querySelector('[data-vaul-overlay]')).toBeNull();
  rerender(<Example open modal />);
  expect(document.querySelector('[data-vaul-overlay]')).toBeTruthy();
});

test('an explicit Close works on a non-dismissible drawer', async () => {
  render(<Example defaultOpen dismissible={false} />);
  await act(async () => fireEvent.click(screen.getByText('Close')));
  await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
  expect(screen.queryByText('Title')).toBeNull();
});

test('unmounting an entire scaled stack restores the original wrapper styles', async () => {
  const wrapper = document.createElement('main');
  wrapper.setAttribute('data-vaul-drawer-wrapper', '');
  wrapper.style.scale = '0.97';
  wrapper.animate = () => ({ cancel() {}, pause() {} } as Animation);
  wrapper.style.setProperty('--drawer-progress', '0.3');
  document.body.append(wrapper);
  try {
    const { unmount } = render(
      <Drawer.Root defaultOpen shouldScaleBackground>
        <Drawer.Content>
          <Drawer.Title>First</Drawer.Title>
          <Drawer.NestedRoot defaultOpen>
            <Drawer.Content>
              <Drawer.Title>Second</Drawer.Title>
              <Drawer.NestedRoot defaultOpen>
                <Drawer.Content>
                  <Drawer.Title>Third</Drawer.Title>
                </Drawer.Content>
              </Drawer.NestedRoot>
            </Drawer.Content>
          </Drawer.NestedRoot>
        </Drawer.Content>
      </Drawer.Root>,
    );
    expect(wrapper.style.getPropertyValue('--vaul-background-progress')).toBe('1');
    unmount();
    expect(wrapper.style.getPropertyValue('--vaul-background-progress')).toBe('');
    expect(wrapper.style.getPropertyValue('--drawer-progress')).toBe('0.3');
    expect(wrapper.style.scale).toBe('0.97');
  } finally {
    wrapper.remove();
  }
});

test('body portals share a host and release it after the last unmount', () => {
  // The SDK moves a popup to body in browsers without the popover API,
  // including jsdom. Plain portal children stay in the React portal itself.
  const portal = (
    <Drawer.Root>
      <Drawer.Portal>
        <span>Portalled</span>
      </Drawer.Portal>
    </Drawer.Root>
  );
  const first = render(portal);
  const host = screen.getByText('Portalled').parentElement!;
  expect(host.parentElement).toBe(document.body);
  const second = render(portal);
  expect(screen.getAllByText('Portalled').map((child) => child.parentElement === host)).toEqual([true, true]);
  first.unmount();
  expect(screen.getByText('Portalled').parentElement).toBe(host);
  second.unmount();
  expect(host.isConnected).toBe(false);
});
