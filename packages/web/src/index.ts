import '@vaul/core/style.css';
import { define } from './options.js';
import { Root, NestedRoot } from './root.js';
import { Trigger, Portal, Overlay, Content, Handle, Title, Description, Close } from './parts.js';

export { createDrawerController, sheetPhysics } from '@vaul/core';
export type {
  Container,
  DialogProps,
  DialogProps as DrawerRootProps,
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
export { Root, NestedRoot };
export * from './parts.js';

export const Drawer = { Root, NestedRoot, Trigger, Portal, Overlay, Content, Handle, Title, Description, Close };

const tags = {
  'vaul-root': Root,
  'vaul-nested-root': NestedRoot,
  'vaul-trigger': Trigger,
  'vaul-portal': Portal,
  'vaul-overlay': Overlay,
  'vaul-content': Content,
  'vaul-handle': Handle,
  'vaul-title': Title,
  'vaul-description': Description,
  'vaul-close': Close,
};

type VaulTagNameMap = { [K in keyof typeof tags]: InstanceType<(typeof tags)[K]> };

declare global {
  interface HTMLElementTagNameMap extends VaulTagNameMap {}
}

for (const [tag, element] of Object.entries(tags)) define(tag, element);
