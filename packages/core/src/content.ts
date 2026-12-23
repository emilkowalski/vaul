import type { DrawerController } from '@ui-sdk/core/drawer';
import { adoptDrawerStyles, attachContainer, attachInsets } from '../../../src/container-frame';
import { NESTED_DISPLACEMENT } from '../../../src/constants';
import { attachDismissCallbacks, type DismissHandlers } from '../../../src/dismiss-core';
import { attachDragCallbacks, type DragCallbacks } from '../../../src/drag-core';
import { retainDragGate } from '../../../src/drag-gate';
import { watchFields, capHeight } from '../../../src/fields';
import { createFocus, revealFocus } from '../../../src/focus-core';
import { nativeScroll } from '../../../src/lazy';
import { mixTranslate, retainSpringKeyframes } from '../../../src/spring-keyframes';
import { followSettle, holdParentStack, startExit } from '../../../src/stack';
import type { ContentProps, DialogProps, DrawerState, SnapPoint } from './api';
import { mountSlot, move, type Primitive } from './renderer';

type Ref = { current: HTMLElement | null };
export interface Stack {
  sheet: Ref;
  parents: Ref[];
  depth: number;
}
export interface Context extends Stack {
  options: DialogProps;
  state: DrawerState;
  points?: SnapPoint[];
  driverProjection: number;
  sideways: boolean;
  overlayDimmed: boolean;
  overlay: Ref;
  controller?: DrawerController;
  drag: { current: DragCallbacks };
  dismiss: { current: DismissHandlers };
}

type Dispose = void | (() => void);
function clean(...effects: Dispose[]) {
  return () => {
    for (const effect of effects.reverse()) effect?.();
  };
}

// A snap point or controlled prop may change mid-gesture. Keep each listener
// alive for its own lifetime rather than rebinding the sheet on every render.
function effect() {
  let previous: unknown[] | undefined;
  let stop: Dispose;
  return {
    run(keys: unknown[], attach: () => Dispose) {
      if (previous && keys.every((key, index) => previous![index] === key)) return;
      previous = keys;
      stop?.();
      stop = attach();
    },
    destroy() {
      stop?.();
    },
  };
}

function contentAttributes(ctx: Context) {
  return {
    'data-vaul-drawer': '',
    'data-vaul-drawer-direction': ctx.options.direction ?? 'bottom',
    'data-vaul-snap-points': String(ctx.state.hasSnapPoints),
    'data-vaul-custom-container': String(!!ctx.state.container),
    'data-vaul-non-dismissible': ctx.options.dismissible === false ? '' : undefined,
    'data-vaul-handle-only': ctx.options.handleOnly ? '' : undefined,
    'data-drawer-no-drag': ctx.options.handleOnly ? '' : undefined,
    'data-vaul-delayed-snap-points': 'false',
    'data-vaul-animate': 'true',
    'data-state': ctx.state.open ? 'open' : 'closed',
    ...(ctx.sideways && { 'data-driver': 'scroll-snap' }),
  };
}

export function mountContent(sdk: Primitive, ctx: Context, el: HTMLElement, initial: ContentProps) {
  let props = initial;
  const { parents, overlay, dismiss, drag, sideways } = ctx;
  const doc = el.ownerDocument;
  const view = doc.defaultView!;
  const viewport = doc.createElement('div');
  // Mobile WebKit generates a click on a plain div only when it has a
  // click listener. The SDK's document listener handles the actual dismissal.
  viewport.addEventListener('click', () => {});
  el.before(viewport);
  const sheet = sideways ? doc.createElement('div') : el;
  let target = viewport;
  if (sideways) {
    sheet.dataset.vaulAxis = ctx.options.direction;
    target = doc.createElement('div');
    target.dataset.vaulUpright = '';
    sheet.append(target);
    viewport.append(sheet);
  }
  const restore = move(el, target);
  ctx.sheet.current = sheet;
  const inline = {
    position: el.style.position,
    top: el.style.top,
    left: el.style.left,
    right: el.style.right,
    inset: el.style.inset,
  };
  const previousStep = el.style.getPropertyValue('--vaul-nested-scale-step');
  const resize = () => {
    const horizontal = ctx.options.direction === 'left' || ctx.options.direction === 'right';
    const cross = horizontal ? view.innerHeight : view.innerWidth;
    if (!previousStep && cross) el.style.setProperty('--vaul-nested-scale-step', String(NESTED_DISPLACEMENT / cross));
    if (sideways && el.offsetWidth) sheet.style.height = el.offsetWidth + 'px';
  };
  resize();
  view.addEventListener('resize', resize);
  const observer = sideways ? new ResizeObserver(resize) : undefined;
  observer?.observe(el);

  const host = mountSlot(sdk, 'viewport', viewport, {});
  const release = retainSpringKeyframes(sheet, 'translate', mixTranslate(sheet));
  const root = el.getRootNode();
  if (root instanceof ShadowRoot) adoptDrawerStyles(root);
  const focus = createFocus({ current: el }, () => ({
    ...props,
    modal: ctx.state.modal,
    autoFocus: ctx.options.autoFocus,
  }));
  const focusProps = () => ({ initialFocus: focus.initialFocus, finalFocus: focus.finalFocus });
  focus.setOpen(ctx.state.open);
  const slot = mountSlot(sdk, 'content', el, focusProps(), () => contentAttributes(ctx), sheet);
  const releaseDrag = retainDragGate();
  const geometry = effect();
  const active = effect();
  const native = effect();
  const flick = effect();
  const callbacks = effect();
  const refresh = () => {
    const { state, options, points, driverProjection, controller } = ctx;
    const { open, modal, container } = state;
    const { direction = 'bottom', dismissible = true } = options;
    const largest = points?.at(-1);
    const driver = sheet.dataset.driver;
    geometry.run([direction, container], () =>
      clean(
        attachContainer(el, container, overlay),
        capHeight(el, direction),
        attachInsets(el, direction, container, () => inline),
      ),
    );
    active.run([open, direction, modal, largest, controller], () => {
      if (!open) return;
      return clean(
        attachDismissCallbacks(el, dismiss),
        watchFields(el, direction, modal === true),
        controller && largest !== undefined ? revealFocus(el, controller, largest) : undefined,
        holdParentStack(parents),
        followSettle(el, overlay, parents),
      );
    });
    callbacks.run([driver, !!options.onDrag || !!options.onRelease], () => {
      if (options.onDrag || options.onRelease) return attachDragCallbacks(el, drag, driver);
    });
    native.run([driver, open, direction, dismissible], () => {
      if (driver !== 'scroll-snap') return;
      if (open) return nativeScroll.use((module) => module.attachNativeScroll(el, dismissible));
      const pointerEvents = viewport.style.pointerEvents;
      viewport.style.pointerEvents = 'none';
      return () => {
        viewport.style.pointerEvents = pointerEvents;
      };
    });
    flick.run([driverProjection, driver], () => {
      if (driver === 'scroll-snap' && driverProjection)
        return nativeScroll.use((module) => module.skipStopsOnFlick(el, driverProjection));
    });
  };
  const changed = new MutationObserver(refresh);
  changed.observe(sheet, { attributes: true, attributeFilter: ['data-driver'] });
  refresh();
  return {
    close() {
      focus.setOpen(false);
      startExit(sheet, overlay, parents, drag, !!ctx.options.physics);
    },
    update(next: ContentProps) {
      props = next;
      focus.setOpen(ctx.state.open);
      slot.update(focusProps());
      refresh();
    },
    destroy() {
      changed.disconnect();
      observer?.disconnect();
      view.removeEventListener('resize', resize);
      focus.destroy();
      flick.destroy();
      native.destroy();
      callbacks.destroy();
      active.destroy();
      geometry.destroy();
      releaseDrag();
      slot.destroy();
      release();
      host.destroy();
      if (!previousStep) el.style.removeProperty('--vaul-nested-scale-step');
      restore?.();
      viewport.remove();
      if (ctx.sheet.current === sheet) ctx.sheet.current = null;
    },
  };
}
