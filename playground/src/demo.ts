import type { DialogProps, ContentProps } from '@vaul/core';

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
}

export interface MountedDemo {
  update(demo: Demo): void;
  destroy(): void;
}

export type Mount = (target: HTMLElement, demo: Demo) => MountedDemo | Promise<MountedDemo>;
