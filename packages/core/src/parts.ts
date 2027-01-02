import { mixNumber, retainSpringKeyframes } from '../../../src/spring-keyframes';
import type { PartName, PartProps } from './api';
import { mountContent, type Context } from './content';
import { shouldMount } from './options';
import { mountSlot, move, type Primitive } from './renderer';

type Options = PartProps['trigger'] &
  PartProps['content'] &
  PartProps['portal'] &
  PartProps['close'] &
  PartProps['handle'];
export type Registration = {
  name: PartName;
  props: Options;
  element: HTMLElement;
  refresh(): void;
  close?(): void;
  destroy(): void;
};

function portal(ctx: Context, el: HTMLElement) {
  const target = ctx.state.container ?? el.ownerDocument.body;
  const previous = el.style.display;
  el.style.display = 'contents';
  el.dataset.vaulNoElevate = '';
  const restore = move(el, target);
  return {
    update() {},
    destroy() {
      restore?.();
      el.style.display = previous;
      delete el.dataset.vaulNoElevate;
    },
  };
}

function backdrop(sdk: Primitive, ctx: Context, el: HTMLElement) {
  ctx.overlay.current = el;
  const restore = retainSpringKeyframes(el, 'opacity', mixNumber);
  const slot = mountSlot(sdk, 'backdrop', el, {}, () => ({
    'data-vaul-overlay': '',
    'data-vaul-snap-points': String(ctx.state.open && ctx.state.hasSnapPoints),
    'data-vaul-snap-points-overlay': String(ctx.state.open && ctx.overlayDimmed),
    'data-vaul-animate': 'true',
    'data-state': ctx.state.open ? 'open' : 'closed',
  }));
  return {
    update() {
      slot.update({});
    },
    destroy() {
      slot.destroy();
      restore();
      if (ctx.overlay.current === el) ctx.overlay.current = null;
    },
  };
}

function handle(sdk: Primitive, ctx: Context, el: HTMLElement, initial: PartProps['handle']) {
  let props = initial;
  const resize = ctx.state.resizable;
  const label = resize && !el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby');
  if (label) el.setAttribute('aria-label', 'Resize drawer');
  el.dataset.vaulHandle = '';
  el.dataset.vaulDrawerVisible = String(ctx.state.open);
  if (!resize) el.setAttribute('aria-hidden', 'true');
  const prevent = (event: Event) => {
    if (props.preventCycle) event.preventDefault();
  };
  if (resize) el.addEventListener('click', prevent);
  // Enlarges the target to 44px. A renderer with children for the handle has to wrap them in
  // this span itself. Moving nodes it may still update would break it.
  const hitArea = el.querySelector('[data-vaul-handle-hitarea]') ? null : el.ownerDocument.createElement('span');
  if (hitArea) {
    hitArea.dataset.vaulHandleHitarea = '';
    hitArea.setAttribute('aria-hidden', 'true');
    el.append(hitArea);
  }
  const slot = resize ? mountSlot(sdk, 'handle', el, {}) : null;
  return {
    update(next: PartProps['handle']) {
      props = next;
      const visible = String(ctx.state.open);
      if (el.dataset.vaulDrawerVisible !== visible) el.dataset.vaulDrawerVisible = visible;
    },
    destroy() {
      slot?.destroy();
      el.removeEventListener('click', prevent);
      hitArea?.remove();
      if (label) el.removeAttribute('aria-label');
      if (!resize) el.removeAttribute('aria-hidden');
      delete el.dataset.vaulHandle;
      delete el.dataset.vaulDrawerVisible;
    },
  };
}

type Mounted = { update(props: Options): void; close?(): void; destroy(): void };

function mount(sdk: Primitive, ctx: Context, name: PartName, el: HTMLElement, props: Options, id: string): Mounted {
  switch (name) {
    case 'portal':
      return portal(ctx, el);
    case 'overlay':
      return backdrop(sdk, ctx, el);
    case 'content':
      return mountContent(sdk, ctx, el, props);
    case 'handle':
      return handle(sdk, ctx, el, props);
    case 'trigger': {
      const slot = mountSlot(sdk, name, el, { ...props, id }, (attrs) => ({
        'data-state': attrs['data-open'] !== undefined ? 'open' : 'closed',
      }));
      return { update: (next) => slot.update({ ...next, id }), destroy: slot.destroy };
    }
    case 'close': {
      const convert = ({ value, action }: PartProps['close']) => ({
        id,
        value: value === undefined ? undefined : String(value),
        action,
      });
      const slot = mountSlot(sdk, name, el, convert(props));
      return { update: (next) => slot.update(convert(next)), destroy: slot.destroy };
    }
    case 'description':
    case 'title': {
      const slot = mountSlot(sdk, name, el, {});
      return { update() {}, destroy: slot.destroy };
    }
  }
}

export function register(
  sdk: Primitive,
  ctx: Context,
  name: PartName,
  element: HTMLElement,
  props: Options,
  id: string,
): Registration {
  let binding: Mounted | undefined;
  let previous: unknown;
  const conditional = name === 'overlay' || name === 'content' ? name : undefined;
  const registration: Registration = {
    name,
    element,
    props,
    close() {
      binding?.close?.();
    },
    refresh() {
      const { state } = ctx;
      const show = !conditional || shouldMount(conditional, state);
      const key =
        name === 'handle'
          ? state.resizable
          : name === 'portal'
          ? state.container
          : name === 'content'
          ? ctx.sideways
            ? ctx.options.direction
            : false
          : undefined;
      if (binding && (!show || key !== previous)) {
        const before = binding;
        binding = undefined;
        before.destroy();
      }
      previous = key;
      if (conditional) element.toggleAttribute('data-vaul-hidden', !show);
      if (!show) {
        if (element.hidden !== true) element.hidden = true;
        return;
      }
      if (binding) binding.update(registration.props);
      else {
        if (conditional) element.hidden = false;
        binding = mount(sdk, ctx, name, element, registration.props, id);
      }
    },
    destroy() {
      binding?.destroy();
      if (conditional) element.removeAttribute('data-vaul-hidden');
      binding = undefined;
    },
  };
  return registration;
}
