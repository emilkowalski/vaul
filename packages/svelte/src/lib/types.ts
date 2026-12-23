import type { DialogProps as Options, PartProps } from '@vaul/core';
import type { Snippet } from 'svelte';
import type { HTMLAttributes, HTMLButtonAttributes } from 'svelte/elements';

type ElementProps<T extends HTMLElement, Options, Attributes = HTMLAttributes<T>> = Omit<Attributes, keyof Options> &
  Options & { ref?: T | null };

export type DialogProps = Options & { children?: Snippet };
export type DrawerRootProps = DialogProps;
export type TriggerProps = ElementProps<HTMLButtonElement, PartProps['trigger'], HTMLButtonAttributes>;
export type CloseProps = ElementProps<HTMLButtonElement, PartProps['close'], HTMLButtonAttributes>;
export type PortalProps = ElementProps<HTMLDivElement, PartProps['portal']>;
export type OverlayProps = ElementProps<HTMLDivElement, PartProps['overlay']>;
export type ContentProps = ElementProps<HTMLDivElement, PartProps['content']>;
export type HandleProps = ElementProps<HTMLButtonElement | HTMLDivElement, PartProps['handle']>;
export type TitleProps = ElementProps<HTMLHeadingElement, PartProps['title']>;
export type DescriptionProps = ElementProps<HTMLParagraphElement, PartProps['description']>;
