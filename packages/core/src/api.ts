import type { DrawerContentProps } from '@ui-sdk/core/drawer';
import type {
  Container,
  DialogProps,
  FocusOutsideEvent,
  PointerDownOutsideEvent,
  SnapPoint,
} from '../../../src/core-types';
export type {
  DialogProps,
  Container,
  SnapPoint,
  DrawerDirection,
  FocusOutsideEvent,
  PointerDownOutsideEvent,
  OpenChangeDetails,
  SnapPointChangeDetails,
} from '../../../src/core-types';
export {
  createDrawerController,
  sheetPhysics,
  type DrawerController,
  type DrawerDriver,
  type SheetPhysics,
  type DrawerOpenChangeReason,
  type DrawerSnapPointChangeReason,
  type DrawerDismissAttemptDetails,
} from '@ui-sdk/core/drawer';

export interface ContentProps extends Pick<DrawerContentProps, 'initialFocus' | 'finalFocus' | 'keepMounted'> {
  forceMount?: boolean;
  onOpenAutoFocus?: (event: Event) => void;
  onCloseAutoFocus?: (event: Event) => void;
  onEscapeKeyDown?: (event: KeyboardEvent) => void;
  onPointerDownOutside?: (event: PointerDownOutsideEvent) => void;
  onFocusOutside?: (event: FocusOutsideEvent) => void;
  onInteractOutside?: (event: PointerDownOutsideEvent | FocusOutsideEvent) => void;
}
export interface PartProps {
  trigger: { disabled?: boolean; focusableWhenDisabled?: boolean; payload?: unknown; shortcut?: string };
  portal: { container?: Container | null; forceMount?: boolean };
  overlay: { forceMount?: boolean };
  content: ContentProps;
  title: {};
  description: {};
  handle: { preventCycle?: boolean };
  close: { value?: string | number; action?: (event: Event | undefined, details: { source: string }) => unknown };
}
export type PartName = keyof PartProps;
export interface DrawerState {
  open: boolean;
  present: boolean;
  modal: boolean | 'trap-focus';
  hasSnapPoints: boolean;
  resizable: boolean;
  activeSnapPoint: SnapPoint | null;
  container?: Container | null;
}
export interface Binding<P extends PartName = PartName> {
  update(props: PartProps[P]): void;
  destroy(): void;
}
export interface DrawerInstance {
  readonly state: DrawerState;
  update(options: DialogProps): void;
  subscribe(listener: (state: DrawerState) => void): () => void;
  bind<P extends PartName>(part: P, element: HTMLElement, props?: PartProps[P]): Binding<P>;
  destroy(): void;
}
