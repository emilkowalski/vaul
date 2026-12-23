import { partOptions, shouldMount, type Binding, type PartName, type PartProps } from '@vaul/core';
import {
  Fragment,
  defineComponent,
  getCurrentInstance,
  h,
  inject,
  mergeProps,
  provide,
  shallowRef,
  watch,
  type ButtonHTMLAttributes,
  type ComponentObjectPropsOptions,
  type DefineComponent,
  type HTMLAttributes,
  type VNode,
} from 'vue';
import { declare, drawerKey, portalKey } from './root.js';

const tags = {
  trigger: 'button',
  portal: 'div',
  overlay: 'div',
  content: 'div',
  title: 'h2',
  description: 'p',
  handle: 'div',
  close: 'button',
} as const;

type PartElement<P extends PartName> = P extends 'handle'
  ? HTMLButtonElement | HTMLDivElement
  : HTMLElementTagNameMap[(typeof tags)[P]];

type Props<P extends PartName> = PartProps[P] &
  Omit<P extends 'trigger' | 'close' ? ButtonHTMLAttributes : HTMLAttributes, keyof PartProps[P]>;

export type TriggerProps = Props<'trigger'>;
export type PortalProps = Props<'portal'>;
export type OverlayProps = Props<'overlay'>;
export type ContentProps = Props<'content'>;
export type TitleProps = Props<'title'>;
export type DescriptionProps = Props<'description'>;
export type HandleProps = Props<'handle'>;
export type CloseProps = Props<'close'>;

function part<P extends PartName>(name: P) {
  return defineComponent(
    (props: PartProps[P], { attrs, expose, slots }) => {
      const context = inject(drawerKey, null);
      if (!context) throw new Error(`Vaul's ${name} must be inside Drawer.Root.`);
      const { drawer, state } = context;
      const element = shallowRef<HTMLElement | null>(null);
      expose({ element });

      const anchored = name === 'content' || name === 'portal';
      // Vue only forwards an SFC's scoped CSS automatically to single-element roots.
      const scopeId = anchored && getCurrentInstance()?.vnode.scopeId;
      const trigger = name === 'trigger' ? (props as PartProps['trigger']) : null;
      const portal = name === 'content' ? inject(portalKey, null) : null;
      if (name === 'portal') provide(portalKey, props as PartProps['portal']);

      let binding: Binding<P> | undefined;
      const options = () => ({ ...props });
      watch(options, (next) => binding?.update(next));

      function onVnodeMounted(node: VNode) {
        element.value = node.el as HTMLElement;
        binding = drawer.bind(name, element.value, options());
      }

      function onVnodeBeforeUnmount() {
        binding?.destroy();
        binding = undefined;
        element.value = null;
      }

      return () => {
        if (name === 'overlay' && !shouldMount(name, state.value)) return null;
        if (name === 'content' && !shouldMount(name, state.value, props as PartProps['content'], portal ?? undefined)) {
          return h(Fragment, []);
        }
        const hidden = name === 'content' && !state.value.present;

        const tag = name === 'handle' && state.value.resizable ? 'button' : tags[name];
        const children = slots.default?.();
        const node = h(
          tag,
          mergeProps(
            {
              onVnodeMounted,
              onVnodeBeforeUnmount,
              ...(scopeId && { [scopeId]: '' }),
              ...(trigger && { disabled: trigger.disabled && !trigger.focusableWhenDisabled }),
              ...(tag === 'button' && { type: 'button' }),
              ...(name === 'portal' && { style: { display: 'contents' } }),
              ...(hidden && { hidden: true }),
            },
            attrs,
          ),
          name === 'handle' && children
            ? [h('span', { 'data-vaul-handle-hitarea': '', 'aria-hidden': 'true' }, children)]
            : children,
        );

        // Keep Vue's insertion anchors in the original parent when core moves
        // the portal or wraps content in a viewport.
        return anchored ? h(Fragment, [node]) : node;
      };
    },
    {
      name: 'Vaul' + name[0].toUpperCase() + name.slice(1),
      inheritAttrs: false,
      props: declare(partOptions[name]) as ComponentObjectPropsOptions<PartProps[P]>,
    },
  ) as DefineComponent<Props<P>, { element: PartElement<P> | null }>;
}

export const Trigger = part('trigger');
export const Portal = part('portal');
export const Overlay = part('overlay');
export const Content = part('content');
export const Title = part('title');
export const Description = part('description');
export const Handle = part('handle');
export const Close = part('close');
