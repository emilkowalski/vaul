import type { ContentProps, DialogProps } from '@vaul/core';

/** One drawer for a fixture to render. */
export interface Demo {
  options: DialogProps;
  content?: ContentProps;
  heading: string;
  description: string;
  trigger: string;
  list?: string[];
  input?: boolean;
  nested?: Demo;
  preventCycle?: boolean;
  forceMount?: boolean;
  noDrag?: boolean;
  /** Renders a plain button in the drawer with this handler, attached the framework's own way. */
  onPress?: () => void;
  /** Renders a component before the portal that keeps its own state, and gives it a way to show itself. */
  late?: (show: (shown: boolean) => void) => void;
}

export interface MountedDemo {
  update(demo: Demo): void;
  destroy(): void;
}

/** What a fixture exports as `mount`. The suite calls nothing else. */
export type Mount = (target: HTMLElement, demo: Demo) => MountedDemo | Promise<MountedDemo>;

/** An entry in the shell's framework switcher. */
export interface Framework {
  id: string;
  label: string;
  package: string;
  /** Where the shell imports the fixture from, relative to the page. */
  module: string;
}
