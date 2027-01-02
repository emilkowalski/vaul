import '@vaul/core/style.css';
import Root from './Root.svelte';
import Trigger from './Trigger.svelte';
import Portal from './Portal.svelte';
import Overlay from './Overlay.svelte';
import Content from './Content.svelte';
import Handle from './Handle.svelte';
import Title from './Title.svelte';
import Description from './Description.svelte';
import Close from './Close.svelte';

export { Root, Root as NestedRoot, Trigger, Portal, Overlay, Content, Handle, Title, Description, Close };
export const Drawer = { Root, NestedRoot: Root, Trigger, Portal, Overlay, Content, Handle, Title, Description, Close };

export type * from './types.js';
export { createDrawerController, sheetPhysics } from '@vaul/core';
export type {
  Container,
  DrawerController,
  DrawerDirection,
  DrawerDismissAttemptDetails,
  DrawerDriver,
  DrawerOpenChangeReason,
  DrawerSnapPointChangeReason,
  FocusOutsideEvent,
  OpenChangeDetails,
  PointerDownOutsideEvent,
  SheetPhysics,
  SnapPoint,
  SnapPointChangeDetails,
} from '@vaul/core';
