import * as React from 'react';
import type { DismissHandlers } from './dismiss';
import type { DragCallbacks } from './drag-callbacks';
import type { Container, DialogProps, DrawerDirection, SnapPoint } from './types';

/** What `Drawer.Root` tells its parts. */
export type DrawerContextValue = {
  controller: DialogProps['controller'];
  direction: DrawerDirection;
  /**
   * A left or right drawer moved by native scrolling on iOS, which UI SDK only does for bottom
   * drawers: its viewport is turned on its side, and the drawer turned back upright inside it.
   */
  sideways: boolean;
  snapPoints: SnapPoint[] | undefined;
  /** How far to project a flick from the highest stop, in ms. Zero keeps normal snapping. */
  flickProjection: number;
  customPhysics: boolean;
  handleOnly: boolean;
  autoFocus: boolean;
  dismissible: boolean;
  modal: boolean | 'trap-focus';
  open: boolean;
  /** Includes the exit animation, until the primitive reports completion. */
  present: boolean;
  container: Container | null | undefined;
  /** The overlay element, which follows a `container` with the drawer. */
  overlayRef: React.RefObject<HTMLElement | null>;
  /** Whether the overlay dims the page at the current snap point. */
  overlayDimmed: boolean;
  dismissHandlers: React.RefObject<DismissHandlers>;
  setPortalContainer: (container: Container | null | undefined) => void;
  drag: React.RefObject<DragCallbacks>;
};

export const DrawerContext = React.createContext<DrawerContextValue | null>(null);

export function useDrawerContext(part: string) {
  const context = React.useContext(DrawerContext);
  if (!context) {
    throw new Error(`Vaul: <Drawer.${part}> must be used inside <Drawer.Root>.`);
  }
  return context;
}

/**
 * How many levels of a drawer stack scale the page: `null` outside a drawer, zero for a stack
 * that doesn't scale it.
 */
export const BackgroundDepthContext = React.createContext<number | null>(null);

/** Whether `Drawer.Portal` keeps the content mounted while closed. */
export const PortalContext = React.createContext<{ forceMount: boolean }>({ forceMount: false });

/** The drawers this one is opened from inside, closest first. */
export const ParentsContext = React.createContext<Array<React.RefObject<HTMLDivElement | null>>>([]);
