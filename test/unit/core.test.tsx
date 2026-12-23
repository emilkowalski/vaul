// @vitest-environment jsdom
import { expect, test } from 'vitest';
import { createDrawer, createDrawerController, shouldMount } from '../../packages/core/src';

test('updating options on a closed drawer leaves retained parts untouched', async () => {
  const drawer = createDrawer();
  const root = document.createElement('div');
  const mutations: MutationRecord[] = [];
  const observer = new MutationObserver((records) => mutations.push(...records));
  try {
    for (const part of ['overlay', 'content', 'handle'] as const) {
      drawer.bind(part, root.appendChild(document.createElement('div')));
    }
    await Promise.resolve();
    expect(root.querySelectorAll('[hidden]')).toHaveLength(2);
    expect(root.querySelector('[data-vaul-drawer-visible="false"]')).toBeTruthy();
    observer.observe(root, { attributes: true, subtree: true });
    drawer.update({ dismissible: false });
    await Promise.resolve();
    expect([...mutations, ...observer.takeRecords()]).toHaveLength(0);
  } finally {
    observer.disconnect();
    drawer.destroy();
  }
});

test('a mounted drawer can gain, reorder and drop snap points without mutating its options', () => {
  const drawer = createDrawer();
  const snapPoints = [1, 0.25, 0.5];
  try {
    expect(drawer.state.resizable).toBe(false);
    drawer.update({ snapPoints });
    expect(drawer.state).toMatchObject({ resizable: true, activeSnapPoint: 0.25 });
    expect(snapPoints).toEqual([1, 0.25, 0.5]);
    snapPoints[1] = 0.75;
    drawer.update({ snapPoints });
    expect(drawer.state.activeSnapPoint).toBe(0.5);
    drawer.update({ snapPoints: [1] });
    expect(drawer.state).toMatchObject({ resizable: false, activeSnapPoint: 1 });
    drawer.update({});
    expect(drawer.state.activeSnapPoint).toBeNull();
  } finally {
    drawer.destroy();
  }
});

test('subscribers only receive current stops when an open drawer changes snap points', async () => {
  const controller = createDrawerController();
  const drawer = createDrawer({ controller });
  const stops: (number | string | null)[] = [];
  try {
    drawer.bind('trigger', document.createElement('button'));
    await Promise.resolve();
    drawer.subscribe((state) => {
      if (state.open) stops.push(state.activeSnapPoint);
    });
    void controller.open();
    await Promise.resolve();
    drawer.update({ controller, snapPoints: [0.3, 0.6, 0.95] });
    await Promise.resolve();
    controller.setSnapPoint(0.6);
    await Promise.resolve();
    drawer.update({ controller, snapPoints: [0.8, 0.2] });
    expect(drawer.state.activeSnapPoint).toBe(0.2);
    await Promise.resolve();
    drawer.update({ controller });
    await Promise.resolve();
    expect(stops).toEqual([null, 0.3, 0.6, 0.2, null]);

    drawer.update({ controller, snapPoints: ['100', '200'] });
    controller.setSnapPoint('200px');
    await Promise.resolve();
    expect(drawer.state.activeSnapPoint).toBe('200');
    drawer.update({ controller, snapPoints: ['100px', '200px'] });
    expect(drawer.state.activeSnapPoint).toBe('200px');
  } finally {
    drawer.destroy();
  }
});

test('external controls work with and without multiple stops', async () => {
  const controller = createDrawerController();
  const drawer = createDrawer({ controller });
  try {
    drawer.bind('trigger', document.createElement('button'));
    await Promise.resolve();
    void controller.open();
    expect(drawer.state.open).toBe(true);
    drawer.update({ controller, snapPoints: [1, 0.5] });
    controller.setSnapPoint(1);
    expect(controller.getSnapPoint()).toBe(1);
    drawer.update({ controller });
    controller.close();
    expect(drawer.state.open).toBe(false);
  } finally {
    drawer.destroy();
  }
});

test('the handle gets a hit area unless the renderer already has one', async () => {
  const drawer = createDrawer();
  const bare = document.createElement('div');
  const wrapped = document.createElement('div');
  wrapped.innerHTML = '<span data-vaul-handle-hitarea>Grip</span>';
  const bindings = [drawer.bind('handle', bare), drawer.bind('handle', wrapped)];
  try {
    await Promise.resolve();
    expect(bare.innerHTML).toBe('<span data-vaul-handle-hitarea="" aria-hidden="true"></span>');
    expect(wrapped.innerHTML).toBe('<span data-vaul-handle-hitarea="">Grip</span>');
    for (const binding of bindings) binding.destroy();
    expect(bare.childNodes).toHaveLength(0);
    expect(wrapped.textContent).toBe('Grip');
  } finally {
    drawer.destroy();
  }
});

test('the overlay follows the modal state and content can stay mounted while closed', () => {
  const { state } = createDrawer();
  const open = { ...state, present: true };
  expect(shouldMount('overlay', state)).toBe(false);
  expect(shouldMount('overlay', open)).toBe(true);
  expect(shouldMount('overlay', { ...open, modal: false })).toBe(false);
  expect(shouldMount('overlay', { ...open, modal: 'trap-focus' })).toBe(true);
  expect(shouldMount('content', state)).toBe(false);
  expect(shouldMount('content', { ...open, modal: false })).toBe(true);
  for (const props of [{ keepMounted: true }, { forceMount: true }]) {
    expect(shouldMount('content', state, props)).toBe(true);
  }
  expect(shouldMount('content', state, {}, { forceMount: true })).toBe(true);
});
