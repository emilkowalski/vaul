'use client';

import { Content } from './content';
import { Close, Description, Handle, Overlay, Portal, Title, Trigger } from './parts';
import { NestedRoot, Root } from './root';
import './style.css';

export { createDrawerController, sheetPhysics } from '@ui-sdk/react/drawer';
export type {
  DrawerController,
  DrawerDismissAttemptDetails,
  DrawerDriver,
  DrawerOpenChangeReason,
  DrawerSnapPointChangeReason,
  SheetPhysics,
} from '@ui-sdk/react/drawer';
export { Close, Content, Description, Handle, NestedRoot, Overlay, Portal, Root, Title, Trigger };
export type { ContentProps } from './content';
export type {
  CloseProps,
  DescriptionProps,
  HandleProps,
  OverlayProps,
  PortalProps,
  TitleProps,
  TriggerProps,
} from './parts';
export type {
  DialogProps,
  DrawerDirection,
  DrawerRootProps,
  FocusOutsideEvent,
  PointerDownOutsideEvent,
  SnapPoint,
  WithFadeFromProps,
  WithoutFadeFromProps,
} from './types';

export const Drawer: {
  Root: typeof Root;
  NestedRoot: typeof NestedRoot;
  Content: typeof Content;
  Overlay: typeof Overlay;
  Trigger: typeof Trigger;
  Portal: typeof Portal;
  Handle: typeof Handle;
  Close: typeof Close;
  Title: typeof Title;
  Description: typeof Description;
} = {
  Root,
  NestedRoot,
  Content,
  Overlay,
  Trigger,
  Portal,
  Handle,
  Close,
  Title,
  Description,
};
