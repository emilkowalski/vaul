import '@vaul/core/style.css';
import { Root, NestedRoot } from './root.js';
import * as parts from './parts.js';

export { createDrawerController, sheetPhysics } from '@vaul/core';
export type {
  Container,
  DialogProps,
  DrawerController,
  DrawerDirection,
  DrawerDismissAttemptDetails,
  DrawerDriver,
  DrawerOpenChangeReason,
  DrawerSnapPointChangeReason,
  DrawerState,
  FocusOutsideEvent,
  OpenChangeDetails,
  PointerDownOutsideEvent,
  SheetPhysics,
  SnapPoint,
  SnapPointChangeDetails,
} from '@vaul/core';
export { Root, NestedRoot, type DrawerRootProps } from './root.js';
export * from './parts.js';

export const Drawer: typeof parts & { Root: typeof Root; NestedRoot: typeof NestedRoot } = {
  Root,
  NestedRoot,
  ...parts,
};
