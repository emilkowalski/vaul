import {
  createDrawer,
  rootOptions,
  type DialogProps,
  type DrawerInstance,
  type DrawerState,
  type OpenChangeDetails,
  type OptionKind,
  type PartProps,
  type SnapPoint,
} from '@vaul/core';
import {
  defineComponent,
  inject,
  onBeforeUnmount,
  onUnmounted,
  provide,
  shallowRef,
  watch,
  type DefineSetupFnComponent,
  type InjectionKey,
  type ComponentObjectPropsOptions,
  type Prop,
  type ShallowRef,
} from 'vue';

export type DrawerRootProps = DialogProps & { modelValue?: boolean };

export const drawerKey: InjectionKey<{ drawer: DrawerInstance; state: ShallowRef<DrawerState> }> = Symbol('VaulRoot');
export const portalKey: InjectionKey<PartProps['portal']> = Symbol('VaulPortal');

// Vue casts absent Boolean props to false. Core uses undefined for uncontrolled
// values and for defaults such as modal and dismissible.
const optionalBoolean = { type: Boolean, default: undefined };
const constructors: { [K in OptionKind]?: Prop<unknown> } = {
  boolean: optionalBoolean,
  number: Number,
  string: String,
};

/** Vue drops props a component doesn't declare, so declare whatever core accepts. */
export const declare = (options: Record<string, OptionKind>): Record<string, Prop<unknown> | null> =>
  Object.fromEntries(Object.entries(options).map(([name, kind]) => [name, constructors[kind] ?? null]));

// Requests to open and close go out as events.
const { onOpenChange: _, ...declared } = rootOptions;

const events = {
  openChange: (_open: boolean, _details: OpenChangeDetails) => true,
  'update:open': (_open: boolean) => true,
  'update:modelValue': (_open: boolean) => true,
  'update:activeSnapPoint': (_point: SnapPoint | null) => true,
};

export const Root: DefineSetupFnComponent<DrawerRootProps, typeof events> = defineComponent(
  (props: DrawerRootProps, { slots, emit }) => {
    const parent = inject(drawerKey, null);

    function options(): DialogProps {
      const { modelValue, ...rest } = props;
      return {
        ...rest,
        open: props.open ?? modelValue,
        snapPoints: props.snapPoints?.slice(),
        physics: props.physics && { ...props.physics },
        persistentElements: Array.isArray(props.persistentElements)
          ? props.persistentElements.slice()
          : props.persistentElements,
        onOpenChange(open, details) {
          emit('openChange', open, details);
          if (details.canceled) return;
          emit('update:open', open);
          emit('update:modelValue', open);
        },
        setActiveSnapPoint(point) {
          props.setActiveSnapPoint?.(point);
          emit('update:activeSnapPoint', point);
        },
      };
    }

    const drawer = createDrawer(options(), parent?.drawer);
    const state = shallowRef(drawer.state);
    provide(drawerKey, { drawer, state });
    provide(portalKey, {});

    const unsubscribe = drawer.subscribe((next) => {
      state.value = next;
    });
    watch(options, (next) => drawer.update(next));
    onBeforeUnmount(unsubscribe);
    onUnmounted(() => drawer.destroy());

    return () => slots.default?.();
  },
  {
    name: 'VaulRoot',
    inheritAttrs: false,
    props: {
      ...declare(declared),
      modelValue: optionalBoolean,
      modal: { type: [Boolean, String], default: undefined },
    } as ComponentObjectPropsOptions<DrawerRootProps>,
    emits: events,
  },
);

export const NestedRoot: typeof Root = Root;
