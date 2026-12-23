import {
  createDrawer,
  type DialogProps,
  type DrawerInstance,
  type DrawerState,
  type OpenChangeDetails,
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
  type PropType,
  type ShallowRef,
} from 'vue';

export type DrawerRootProps = DialogProps & { modelValue?: boolean };

export const drawerKey: InjectionKey<{ drawer: DrawerInstance; state: ShallowRef<DrawerState> }> = Symbol('VaulRoot');
export const portalKey: InjectionKey<PartProps['portal']> = Symbol('VaulPortal');

// Vue casts absent Boolean props to false. Core uses undefined for uncontrolled
// values and for defaults such as modal and dismissible.
export const optionalBoolean = { type: Boolean, default: undefined };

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
      modelValue: optionalBoolean,
      open: optionalBoolean,
      defaultOpen: optionalBoolean,
      onClose: null,
      onAnimationEnd: null,
      direction: null,
      dismissible: optionalBoolean,
      modal: { type: [Boolean, String] as PropType<DialogProps['modal']>, default: undefined },
      snapPoints: null,
      activeSnapPoint: null,
      setActiveSnapPoint: null,
      fadeFromIndex: Number,
      snapToSequentialPoint: optionalBoolean,
      handleOnly: optionalBoolean,
      shouldScaleBackground: optionalBoolean,
      setBackgroundColorOnScale: optionalBoolean,
      container: null,
      autoFocus: optionalBoolean,
      onDrag: null,
      onRelease: null,
      driver: null,
      physics: null,
      modalAbove: null,
      onSnapPointChange: null,
      onDismissAttempt: null,
      controller: null,
      closeOnOutsidePress: optionalBoolean,
      themeColor: optionalBoolean,
      preventEdgeSwipe: optionalBoolean,
      persistentElements: null,
      expandOnScroll: optionalBoolean,
      debug: optionalBoolean,
      nested: optionalBoolean,
      closeThreshold: Number,
      scrollLockTimeout: Number,
      fixed: optionalBoolean,
      repositionInputs: optionalBoolean,
      noBodyStyles: optionalBoolean,
      disablePreventScroll: optionalBoolean,
      preventScrollRestoration: optionalBoolean,
    },
    emits: events,
  },
);

export const NestedRoot: typeof Root = Root;
