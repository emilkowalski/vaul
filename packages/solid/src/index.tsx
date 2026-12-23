import {
  createContext,
  createEffect,
  createSignal,
  omit,
  onCleanup,
  onSettled,
  Show,
  untrack,
  useContext,
  type Accessor,
} from 'solid-js';
import { registerDelegatedRoot, unregisterDelegatedRoot, type JSX } from '@solidjs/web';
import {
  createDrawer,
  type Binding,
  type DialogProps as Options,
  type DrawerInstance,
  type DrawerState,
  type PartName,
  type PartProps,
} from '@vaul/core';
import '@vaul/core/style.css';

export { createDrawerController, sheetPhysics } from '@vaul/core';
export type {
  Container,
  DrawerController,
  DrawerDirection,
  DrawerDismissAttemptDetails,
  DrawerDriver,
  DrawerOpenChangeReason,
  DrawerSnapPointChangeReason,
  FocusOutsideEvent,
  OpenChangeDetails,
  PointerDownOutsideEvent,
  SheetPhysics,
  SnapPoint,
  SnapPointChangeDetails,
} from '@vaul/core';

export type DialogProps = Options & { children?: JSX.Element };
export type DrawerRootProps = DialogProps;
type NativePart<P extends PartName, Tag extends keyof JSX.IntrinsicElements> = Omit<
  JSX.IntrinsicElements[Tag],
  keyof PartProps[P]
> &
  PartProps[P];
export type TriggerProps = NativePart<'trigger', 'button'>;
export type CloseProps = NativePart<'close', 'button'>;
export type PortalProps = NativePart<'portal', 'div'>;
export type ContentProps = NativePart<'content', 'div'>;
export type OverlayProps = NativePart<'overlay', 'div'>;
export type HandleProps = JSX.HTMLAttributes<HTMLButtonElement | HTMLDivElement> & PartProps['handle'];
export type TitleProps = JSX.IntrinsicElements['h2'];
export type DescriptionProps = JSX.IntrinsicElements['p'];

interface DrawerContextValue {
  drawer: DrawerInstance;
  state: Accessor<DrawerState>;
  portal?: PartProps['portal'];
}

const DrawerContext = createContext<DrawerContextValue | null>(null);

function useDrawer() {
  const context = useContext(DrawerContext);
  if (!context) throw new Error('Drawer parts must be rendered inside Drawer.Root.');
  return context;
}

export function Root(props: DialogProps) {
  const parent = useContext(DrawerContext);
  const options = omit(props, 'children');
  const snapshot = () => ({ ...options });
  const drawer = createDrawer(untrack(snapshot), parent?.drawer);
  const [state, setState] = createSignal(drawer.state);

  onCleanup(() => drawer.destroy());
  onSettled(() => drawer.subscribe(setState));
  createEffect(snapshot, (next) => drawer.update(next), { defer: true });

  return <DrawerContext value={{ drawer, state }}>{props.children}</DrawerContext>;
}

export const NestedRoot = Root;

// Collect only core options in the effect. Solid keeps ownership of all DOM props,
// including user refs and event handlers, via the native element's spread.
function createPart<P extends PartName, T extends PartProps[P]>(name: P, props: T, ...keys: (keyof PartProps[P])[]) {
  const { drawer } = useDrawer();
  let element: HTMLElement;
  let binding: Binding<P> | undefined;
  const ref = (node: HTMLElement) => {
    element = node;
  };

  createEffect(
    () => {
      const options: PartProps[P] = {};
      for (const key of keys) options[key] = props[key];
      return options;
    },
    (options) => {
      if (binding) binding.update(options);
      else {
        binding = drawer.bind(name, element, options);
        // Core can move this subtree outside Solid's original event root.
        if (name === 'portal') registerDelegatedRoot(element);
      }
    },
  );
  onCleanup(() => {
    if (name === 'portal' && binding) unregisterDelegatedRoot(element);
    binding?.destroy();
  });
  return { attrs: omit(props, ...keys), ref };
}

export function Trigger(props: TriggerProps) {
  const { attrs, ref } = createPart('trigger', props, 'disabled', 'focusableWhenDisabled', 'payload', 'shortcut');
  return <button type="button" {...attrs} disabled={props.disabled && !props.focusableWhenDisabled} ref={ref} />;
}

export function Close(props: CloseProps) {
  const { attrs, ref } = createPart('close', props, 'value', 'action');
  return <button type="button" {...attrs} ref={ref} />;
}

export function Title(props: TitleProps) {
  const { ref } = createPart('title', props);
  return <h2 {...props} ref={ref} />;
}

export function Description(props: DescriptionProps) {
  const { ref } = createPart('description', props);
  return <p {...props} ref={ref} />;
}

export function Portal(props: PortalProps) {
  const context = useDrawer();
  const { attrs, ref } = createPart('portal', props, 'container', 'forceMount');
  const style = () => {
    const value = props.style;
    return typeof value === 'string' ? value + ';display:contents' : { ...value, display: 'contents' as const };
  };
  return (
    <div {...attrs} style={style()} ref={ref}>
      <DrawerContext value={{ ...context, portal: props }}>{props.children}</DrawerContext>
    </div>
  );
}

export function Overlay(props: OverlayProps) {
  const { state } = useDrawer();
  function MountedOverlay() {
    const { attrs, ref } = createPart('overlay', props, 'forceMount');
    return <div {...attrs} ref={ref} />;
  }
  return (
    <Show when={state().present && state().modal !== false}>
      <MountedOverlay />
    </Show>
  );
}

export function Content(props: ContentProps) {
  const { state, portal } = useDrawer();
  function MountedContent() {
    const { attrs, ref } = createPart(
      'content',
      props,
      'initialFocus',
      'finalFocus',
      'keepMounted',
      'forceMount',
      'onOpenAutoFocus',
      'onCloseAutoFocus',
      'onEscapeKeyDown',
      'onPointerDownOutside',
      'onFocusOutside',
      'onInteractOutside',
    );
    return <div {...attrs} hidden={!state().present || props.hidden} ref={ref} />;
  }
  return (
    <Show when={state().present || props.keepMounted || props.forceMount || portal?.forceMount}>
      <MountedContent />
    </Show>
  );
}

export function Handle(props: HandleProps) {
  const { state } = useDrawer();
  return (
    <Show keyed when={state().resizable ? 'button' : 'div'}>
      {(tag) => {
        const { attrs, ref } = createPart('handle', props, 'preventCycle');
        const hitArea = (
          <span data-vaul-handle-hitarea="" aria-hidden="true">
            {props.children}
          </span>
        );
        return tag === 'button' ? (
          <button {...attrs} type="button" ref={ref}>
            {hitArea}
          </button>
        ) : (
          <div {...attrs} ref={ref}>
            {hitArea}
          </div>
        );
      }}
    </Show>
  );
}

export const Drawer = { Root, NestedRoot, Trigger, Portal, Overlay, Content, Handle, Title, Description, Close };
