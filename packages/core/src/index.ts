import {
  createDrawerController,
  drawer,
  type DrawerOptions,
  type SnapPoint as PrimitivePoint,
} from '@ui-sdk/core/drawer';
import { attachBackground, attachBodyColor, backgroundKeyframes } from '../../../src/background-core';
import { dismissalPrevented } from '../../../src/dismiss-core';
import { isIOS } from '../../../src/dom';
import { drawerPhysics, projectionAxis, resolveDrawer, stepOnly } from '../../../src/drawer-options';
import { foreignLayers, keyboard, nativeScroll } from '../../../src/lazy';
import { fromPrimitive, sortSnapPoints, toPrimitive } from '../../../src/snap-points';
import type {
  DialogProps,
  DrawerInstance,
  DrawerState,
  OpenChangeDetails,
  SnapPoint,
  SnapPointChangeDetails,
  PartName,
  PartProps,
} from './api';
import type { Context, Stack } from './content';
import { register, type Registration } from './parts';
import { mountOutlet } from './renderer';

export * from './api';
export * from './options';

const stacks = new WeakMap<DrawerInstance, Stack>();
let nextId = 0;
const point = (snap: SnapPoint) => toPrimitive(snap) as PrimitivePoint;

/** Each framework owns its nodes. Vaul coordinates their lifetimes around
 * the SDK's open request, committed state and eventual exit completion. */
export function createDrawer(initial: DialogProps = {}, parent?: DrawerInstance): DrawerInstance {
  const ancestor = parent && stacks.get(parent);
  const listeners = new Set<(state: DrawerState) => void>();
  const slots = new Set<Registration>();
  let fallback: DialogProps['controller'];
  const id = 'vaul-' + ++nextId;
  let nextPart = 0;
  let disposed = false;
  let scheduled = false;
  let open = initial.open ?? initial.defaultOpen ?? false;
  let present = open;
  let reported = initial.activeSnapPoint;
  let resting: PrimitivePoint | undefined;
  let portal: PartProps['portal'] | undefined;
  let background: (() => void) | undefined;
  let backgroundKey = '';
  let layers: (() => void) | undefined;
  let resize: (() => void) | undefined;
  const initialPoints = sortSnapPoints(initial.snapPoints);
  const ctx: Context = {
    options: initial,
    points: initialPoints,
    state: stateFor(initial, initialPoints),
    sheet: { current: null },
    parents: ancestor ? [ancestor.sheet, ...ancestor.parents] : [],
    depth: 0,
    driverProjection: 0,
    sideways: false,
    overlayDimmed: false,
    overlay: { current: null },
    drag: { current: { open } },
    dismiss: { current: { prevented: new WeakMap() } },
  };

  function stateFor(options: DialogProps, points: Context['points']): DrawerState {
    // The SDK keeps the current stop only if it exists in the new list.
    // Resolve it against the owner's values before notifying subscribers.
    const current = resting === undefined ? undefined : points?.find((stop) => point(stop) === resting);
    return {
      open,
      present,
      modal: options.modal ?? true,
      hasSnapPoints: !!points?.length,
      resizable: (points?.length ?? 0) > 1,
      activeSnapPoint: options.activeSnapPoint ?? current ?? points?.[0] ?? null,
      container: portal?.container !== undefined ? portal.container : options.container,
    };
  }

  function optionsFor(options: DialogProps): DrawerOptions & { id: string; debug?: boolean } {
    const { state, points } = ctx;
    const current = state.activeSnapPoint ?? undefined;
    const axis = projectionAxis(options, open, points, current);
    const size =
      axis && typeof window !== 'undefined' ? (axis === 'width' ? window.innerWidth : window.innerHeight) : 0;
    const resolved = resolveDrawer(options, state.container, points, current, size);
    ctx.controller = options.controller ?? (state.resizable ? (fallback ??= createDrawerController()) : undefined);
    ctx.depth = ancestor ? (ancestor.depth ? ancestor.depth + 1 : 0) : Number(!!options.shouldScaleBackground);
    ctx.sideways = resolved.nativeEdge && options.direction !== 'top';
    ctx.overlayDimmed = resolved.overlayDimmed;
    ctx.driverProjection = resolved.nativeProjection;
    Object.assign(ctx.drag.current, { onDrag: options.onDrag, onRelease: options.onRelease, open });
    if (typeof window !== 'undefined') {
      foreignLayers.preload();
      if (resolved.scrollSnap) nativeScroll.preload();
      if (isIOS()) keyboard.preload();
    }
    return {
      id,
      debug: options.debug,
      open,
      onOpenChange: requestOpen,
      onOpenChangeComplete: complete,
      controller: ctx.controller,
      side: resolved.side,
      modal: present && !open ? false : state.modal,
      dismissible: options.dismissible ?? true,
      closeOnOutsidePress: options.closeOnOutsidePress,
      expandOnScroll: options.expandOnScroll,
      persistentElements: options.persistentElements,
      themeColor: options.themeColor,
      preventEdgeSwipe: options.preventEdgeSwipe,
      onDismissAttempt: options.onDismissAttempt,
      snapPoints: points?.map(point),
      snapPoint: options.activeSnapPoint == null ? options.activeSnapPoint : point(options.activeSnapPoint),
      modalAbove: resolved.modalAbove,
      onSnapPointChange: requestSnap,
      driver: resolved.driver,
      physics: drawerPhysics(options.physics, resolved.projection, !!options.snapToSequentialPoint),
      container: state.container,
    };
  }

  function requestOpen(next: boolean, details: OpenChangeDetails) {
    const { options, points, controller, state, drag } = ctx;
    if (
      !next &&
      options.snapToSequentialPoint &&
      stepOnly(null, details, points, state.activeSnapPoint ?? undefined, controller)
    )
      return;
    if (!next && dismissalPrevented(ctx.dismiss.current, details.reason, details.event)) {
      details.cancel();
      return;
    }
    // A framework may synchronously commit during onOpenChange.
    drag.current.swipeExit =
      !next && details.reason === 'swipe' ? (options.physics ? 'preserve' : 'default') : undefined;
    options.onOpenChange?.(next, details);
    if (details.canceled || disposed) {
      drag.current.swipeExit = undefined;
      return;
    }
    if (options.open === undefined) update(ctx.options, next);
    else if (drag.current.swipeExit)
      requestAnimationFrame(() => {
        drag.current.swipeExit = undefined;
      });
  }

  function requestSnap(value: PrimitivePoint, details: SnapPointChangeDetails) {
    const { options, points, controller, state } = ctx;
    const next = fromPrimitive(points, value);
    if (
      options.snapToSequentialPoint &&
      stepOnly(next, details, points, state.activeSnapPoint ?? undefined, controller)
    )
      return;
    options.onSnapPointChange?.(next, details);
    if (details.canceled || disposed) return;
    reported = next;
    options.setActiveSnapPoint?.(next);
  }

  function complete(next: boolean) {
    if (disposed) return;
    ctx.options.onAnimationEnd?.(next);
    if (next || open || disposed) return;
    present = false;
    resting = undefined;
    const current = ctx.options.activeSnapPoint !== undefined ? ctx.options.activeSnapPoint : reported;
    const first = ctx.points?.[0];
    if (first !== undefined && current != null && current !== first) {
      reported = first;
      ctx.options.setActiveSnapPoint?.(first);
    }
    update(ctx.options);
  }

  // Server rendering only reads the snapshot. The browser creates its
  // own instance on hydration, before any part binds to a DOM node.
  const sdk = typeof window === 'undefined' ? undefined : drawer(optionsFor(initial));
  // Controller changes and uncontrolled snap updates land in the SDK store.
  // Read the committed point, never a request the owner may have refused.
  const unsubscribe = sdk?.subscribe(() => {
    const value = sdk.get().snapPoint;
    if (!open || value == null || ctx.options.activeSnapPoint !== undefined) return;
    if (resting === value) return;
    resting = value;
    // Plain drawers use the SDK's implicit "content" stop. They have no
    // public snap state and don't need a second update when opening.
    const current = ctx.state.activeSnapPoint;
    if (!ctx.points?.length || (current != null && point(current) === value)) return;
    queueMicrotask(() => {
      if (open && !disposed) update(ctx.options);
    });
  });

  function update(options: DialogProps, next = options.open ?? open) {
    if (disposed) return;
    const closing = open && !next;
    const before = ctx.state;
    ctx.options = options;
    open = next;
    if (open) present = true;
    ctx.points = sortSnapPoints(options.snapPoints);
    const state = stateFor(options, ctx.points);
    const changed = (Object.keys(state) as (keyof DrawerState)[]).some((key) => before[key] !== state[key]);
    if (changed) ctx.state = state;
    const resolved = sdk && optionsFor(options);
    if (closing) {
      for (const slot of slots) slot.close?.();
      options.onClose?.();
    }
    // A close callback can synchronously reopen or replace the options.
    if (disposed || open !== next || ctx.options !== options) return;
    if (sdk && resolved) sdk.setOptions(resolved);
    if (changed && state === ctx.state) {
      for (const listener of listeners) listener(state);
    }
    schedule();
  }

  // Bind the portal and backdrop before the sheet, even when a framework
  // invokes children before parents. No timers or intermediate paints.
  function schedule() {
    if (!sdk || scheduled || disposed) return;
    scheduled = true;
    queueMicrotask(() => {
      scheduled = false;
      if (disposed) return;
      const { options, depth } = ctx;
      const direction = options.direction ?? 'bottom';
      const black = options.setBackgroundColorOnScale !== false && !options.noBodyStyles;
      const key = present && depth ? [direction, depth, black, depth > 1 && window.innerWidth].join(':') : '';
      if (key !== backgroundKey) {
        background?.();
        background = undefined;
        backgroundKey = key;
        if (key) {
          const release = attachBackground(depth, direction, (wrapper) =>
            mountOutlet(sdk, wrapper, backgroundKeyframes(depth, window.innerWidth)),
          );
          const body = depth === 1 && black ? attachBodyColor() : undefined;
          background = () => {
            body?.();
            release?.();
          };
        }
      }
      if (open && !layers) layers = foreignLayers.use((m) => m.retainForeignLayers());
      if (!open) {
        layers?.();
        layers = undefined;
      }
      if (present && !resize) {
        const onResize = () => update(ctx.options);
        window.addEventListener('resize', onResize);
        resize = () => window.removeEventListener('resize', onResize);
      }
      if (!present) {
        resize?.();
        resize = undefined;
      }
      for (const slot of slots) if (slot.name === 'portal') slot.refresh();
      for (const slot of slots) if (slot.name !== 'portal' && slot.name !== 'content') slot.refresh();
      for (const slot of slots) if (slot.name === 'content') slot.refresh();
    });
  }

  const instance: DrawerInstance = {
    get state() {
      return ctx.state;
    },
    update: (next) => update(next),
    subscribe(listener) {
      listeners.add(listener);
      listener(ctx.state);
      return () => listeners.delete(listener);
    },
    bind<P extends PartName>(name: P, el: HTMLElement, props: PartProps[P] = {}) {
      if (!sdk) throw new Error('Vaul drawer parts can only bind in the browser.');
      const entry = register(sdk, ctx, name, el, props, String(++nextPart));
      slots.add(entry);
      function setProps(next: PartProps[P]) {
        if (!slots.has(entry)) return;
        entry.props = next;
        if (name === 'content') {
          const { prevented, lastPress } = ctx.dismiss.current;
          ctx.dismiss.current = { prevented, lastPress, ...next };
        }
        if (name === 'portal') {
          portal = next as PartProps['portal'];
          update(ctx.options);
        }
        schedule();
      }
      setProps(props);
      return {
        update: setProps,
        destroy() {
          if (!slots.delete(entry)) return;
          entry.destroy();
          if (name === 'portal') {
            portal = undefined;
            update(ctx.options);
          }
        },
      };
    },
    destroy() {
      if (disposed) return;
      disposed = true;
      unsubscribe?.();
      listeners.clear();
      for (const slot of [...slots].reverse()) slot.destroy();
      slots.clear();
      resize?.();
      layers?.();
      background?.();
      sdk?.destroy();
      stacks.delete(instance);
    },
  };
  stacks.set(instance, ctx);
  return instance;
}
