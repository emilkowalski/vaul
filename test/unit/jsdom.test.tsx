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
