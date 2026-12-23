export * from './directives.js';
export * as Drawer from './directives.js';
export { createDrawerController, sheetPhysics } from '@vaul/core';
export type {
  Container,
  ContentProps,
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

import type { PartProps } from '@vaul/core';

export type TriggerProps = PartProps['trigger'];
export type PortalProps = PartProps['portal'];
export type OverlayProps = PartProps['overlay'];
export type HandleProps = PartProps['handle'];
export type CloseProps = PartProps['close'];
export type TitleProps = PartProps['title'];
export type DescriptionProps = PartProps['description'];
