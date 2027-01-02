import type * as React from 'react';
import type { DialogProps as SharedDialogProps } from './core-types';

export type {
  Container,
  DrawerDirection,
  FocusOutsideEvent,
  OpenChangeDetails,
  PointerDownOutsideEvent,
  SnapPoint,
  SnapPointChangeDetails,
  WithFadeFromProps,
  WithoutFadeFromProps,
} from './core-types';

export type DialogProps = SharedDialogProps<React.PointerEvent<HTMLDivElement>> & { children?: React.ReactNode };
export type DrawerRootProps = DialogProps;
