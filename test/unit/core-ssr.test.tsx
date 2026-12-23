import { drawer } from '@ui-sdk/core/drawer';
import { expect, test, vi } from 'vitest';
import { createDrawer } from '../../packages/core/src';

vi.mock('@ui-sdk/core/drawer', { spy: true });

test('server rendering provides initial and updated snapshots without starting the DOM primitive', () => {
  const parent = createDrawer({ defaultOpen: true, shouldScaleBackground: true });
  const child = createDrawer({ open: false, snapPoints: [1, 0.25] }, parent);
  const states: boolean[] = [];
  const unsubscribe = child.subscribe((state) => states.push(state.open));
  try {
    expect(parent.state).toMatchObject({ open: true, present: true });
    expect(child.state).toMatchObject({ open: false, present: false, activeSnapPoint: 0.25 });
    child.update({ open: true, snapPoints: [1, 0.5], modal: false });
    expect(child.state).toMatchObject({ open: true, present: true, activeSnapPoint: 0.5, modal: false });
    expect(states).toEqual([false, true]);
    expect(drawer).not.toHaveBeenCalled();
  } finally {
    unsubscribe();
    child.destroy();
    parent.destroy();
  }
});
