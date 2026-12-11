import type { DrawerDirection } from './types';

/**
 * Keeps the focused field above the on-screen keyboard by scrolling it into view, as Base UI and
 * Silk do. The drawer itself stays where it is. Only one that's too short to show the field above
 * the keyboard rises onto it, and never past the top of the screen.
 */

const MOTION = { duration: 250, easing: 'cubic-bezier(0.38, 0.7, 0.125, 1)' };
/** The least a raised drawer leaves of the page above it. */
const TOP_GAP = 26;
/** Space kept between the field and the keyboard, and the top of what scrolls. */
const GAP_BELOW = 54;
const GAP_ABOVE = 24;
/** With this much of its scrollable part above the keyboard, a drawer has no need to rise. */
const ENOUGH = 130;
/** Short of this, it rises even where it stayed put at first. */
const BARELY = 80;
/** A smaller change of the visible area is the browser's toolbar. */
const MIN_KEYBOARD = 80;
/** How much shorter a keyboard can get, as without its suggestions, before the drawer follows it down. */
const SLACK = 40;
/** How long the keyboard gets to show up before the drawer goes back down. */
const PATIENCE = 1500;
/** Safari stops a smooth scroll when its own for the same focus resolves, so it's checked on. */
const CHECK_EVERY = 150;
const CHECKS = 4;
const TAP_SLOP = 10;
/** How long after the last scroll it counts as over. */
const REST = 400;

const KEYBOARDLESS =
  /^(button|checkbox|color|date|datetime-local|file|hidden|image|month|radio|range|reset|submit|time|week)$/;

/**
 * The keyboard's height last time, or a guess. Safari only reports it once the keyboard has finished
 * sliding in, which is too late to start moving.
 */
const learned = {
  /** A field was focused without one showing up, so there's a hardware keyboard, most likely. */
  none: false,
  key: (kind: string) => `vaul-keyboard-${innerWidth}x${innerHeight}${kind}`,
  get(kind: string) {
    if (this.none) return 0;
    try {
      const height = Number(localStorage.getItem(this.key(kind)) ?? localStorage.getItem(this.key('')));
      if (height > 0) return height;
    } catch {}
    if (!/iPhone/.test(navigator.platform)) return 0;
    const { width, height } = screen;
    if (innerWidth > Math.min(width, height)) return Math.round(Math.min(width, height) * 0.5);
    // In Safari, part of the keyboard is over its toolbar, which is below the page.
    const standalone = (navigator as { standalone?: boolean }).standalone;
    return Math.round(Math.max(width, height) * (standalone ? 0.45 : 0.38));
  },
  set(kind: string, height: number) {
    this.none = false;
    try {
      localStorage.setItem(this.key(kind), String(height));
    } catch {}
  },
};

function isField(node: unknown): node is HTMLElement {
  if (!(node instanceof HTMLElement) || node.inputMode === 'none') return false;
  if ((node as HTMLInputElement).readOnly) return false;
  return (
    node.isContentEditable ||
    node.tagName === 'TEXTAREA' ||
    (node.tagName === 'INPUT' && !KEYBOARDLESS.test((node as HTMLInputElement).type))
  );
}

/** A number pad is shorter than other keyboards. */
const kindOf = (field: HTMLElement | null) =>
  /^(decimal|number|numeric|tel)$/.test(field?.inputMode || (field as HTMLInputElement | null)?.type || '')
    ? '-pad'
    : '';

/** Where an element's `translate` has it, as opposed to where the layout puts it. */
const translateY = (value: string) => parseFloat(value.split(' ')[1] ?? '') || 0;

const isIOS = () =>
  /iP(hone|ad|od)/.test(navigator.platform) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

/**
 * Chrome calls the visual viewport's listeners in the order they were added, capturing or not, so
 * getting ahead of UI SDK's takes being there before any drawer is.
 */
const silencers = new Set<() => void>();
if (typeof window !== 'undefined') {
  const silenceAll = () => silencers.forEach((silence) => silence());
  window.visualViewport?.addEventListener('resize', silenceAll);
  window.visualViewport?.addEventListener('scroll', silenceAll);
}

/** What drawers still have to put back once their exit is over. */
const leaving = new WeakMap<HTMLElement, () => void>();

export function followKeyboard(content: HTMLElement, direction: DrawerDirection, modal: boolean) {
  const doc = content.ownerDocument;
  const view = doc.defaultView;
  const viewport = view?.visualViewport;
  if (!view || !viewport) return () => {};

  leaving.get(content)?.();
  const pageX = view.scrollX;
  const pageY = view.scrollY;
  /** How much of the screen's bottom the drawer is making way for. */
  let inset = 0;
  let raised = false;
  let rested = '';
  let expecting = 0;
  let waiting = 0;
  let frame = 0;
  let checking = 0;
  let revealing = false;
  let resting = 0;
  /** Scrolled by hand since the field was focused, so it's not scrolled back to. */
  let handsOff = false;
  let reported = Math.round(viewport.height);
  let pressed: EventTarget[] = [];
  let touch: { x: number; y: number } | null = null;
  let host: HTMLElement | null = null;
  let slide: Animation | null = null;
  let slideTimer = 0;
  let disguised: (() => void) | null = null;
  /** Where a smooth scroll under way is headed. */
  let goal: { area: HTMLElement; top: number } | null = null;
  /** Extends what a drawer without a scroll area can scroll, as padding may only squeeze its layout. */
  let spacer: { el: HTMLElement; base: number } | null = null;
  let madeFor: HTMLElement | null = null;
  const rooms = new Map<HTMLElement, { own: number; restore: () => void }>();
  let heldHeight: string | null = null;

  /* Reading the screen ------------------------------------------------------------------- */

  const owns = (field: Element) => {
    for (let node: Node | null = field; node; node = node instanceof ShadowRoot ? node.host : node.parentNode) {
      if (node === content) return true;
      // A field in a drawer inside this one is that drawer's.
      if (node instanceof Element && node.hasAttribute('data-vaul-drawer')) return false;
    }
    return false;
  };

  const focused = () => {
    let active = doc.activeElement;
    while (active?.shadowRoot?.activeElement) active = active.shadowRoot.activeElement;
    return isField(active) && owns(active) ? active : null;
  };

  const covered = () => {
    if (viewport.scale > 1.01) return 0;
    const height = Math.round(view.innerHeight - viewport.offsetTop - viewport.height);
    return height < MIN_KEYBOARD ? 0 : height;
  };

  const scrollAreaOf = (el: HTMLElement) => {
    let area: HTMLElement | null = null;
    for (let node: HTMLElement | null = el.parentElement; node; node = node.parentElement) {
      if (/auto|scroll/.test(view.getComputedStyle(node).overflowY)) {
        area = node;
        // Rather than one with nothing to scroll, like a row that only scrolls sideways.
        if (rooms.has(node) || node.scrollHeight > node.clientHeight + 1) break;
      }
      if (node === content) break;
    }
    return area;
  };

  const reducedMotion = () => view.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* Room to scroll ----------------------------------------------------------------------- */

  function makeRoom(area: HTMLElement, amount: number) {
    rooms.forEach((_, other) => other !== area && trimRoom(other));
    let room = rooms.get(area);
    madeFor = focused();
    if (!room) {
      // Held at its height, so a drawer sized by its content doesn't grow by the room.
      if (heldHeight === null) {
        heldHeight = content.style.height;
        content.style.height = view!.getComputedStyle(content).height;
      }
      const { paddingBottom, overflowY, overflowAnchor, height, boxSizing } = area.style;
      const tall = area.offsetHeight;
      room = {
        own: parseFloat(view!.getComputedStyle(area).paddingBottom) || 0,
        restore: () => Object.assign(area.style, { paddingBottom, overflowY, overflowAnchor, height, boxSizing }),
      };
      rooms.set(area, room);
      // A drawer with nothing to scroll gets to scroll itself.
      if (area === content) area.style.overflowY = 'auto';
      // One sized by what's in it would grow instead of scrolling.
      else Object.assign(area.style, { height: `${tall}px`, boxSizing: 'border-box' });
      area.style.overflowAnchor = 'none';
      area.addEventListener('scroll', onAreaScroll, { passive: true });
    }
    if (area !== content) {
      // Only ever more of it, or what's scrolled would be pulled back as the keyboard's height comes in.
      const now = parseFloat(area.style.paddingBottom) || 0;
      area.style.paddingBottom = `${Math.max(now, room.own + Math.ceil(amount))}px`;
      return;
    }
    if (!spacer) {
      const el = doc.createElement('div');
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = 'position:absolute;top:0;left:0;width:1px;pointer-events:none;visibility:hidden';
      spacer = { el, base: content.scrollHeight };
      content.append(el);
    }
    const now = parseFloat(spacer.el.style.height) || 0;
    spacer.el.style.height = `${Math.max(now, spacer.base + Math.ceil(amount))}px`;
  }

  /** Keeps only the room that's scrolled into, so nothing moves. */
  function trimRoom(area: HTMLElement) {
    const room = rooms.get(area);
    if (!room) return;
    if (area === content && spacer) {
      const end = area.scrollTop + area.clientHeight;
      if (area.scrollTop <= 0) removeRoom(area);
      else spacer.el.style.height = `${Math.min(parseFloat(spacer.el.style.height), Math.max(end, spacer.base))}px`;
      return;
    }
    const spare = area.scrollHeight - area.clientHeight - area.scrollTop;
    const left = parseFloat(area.style.paddingBottom) - room.own - spare;
    if (left < 1 || area.scrollTop <= 0) removeRoom(area);
    else if (spare > 0) area.style.paddingBottom = `${room.own + left}px`;
  }

  function removeRoom(area: HTMLElement) {
    area.removeEventListener('scroll', onAreaScroll);
    rooms.get(area)?.restore();
    rooms.delete(area);
    if (area === content) {
      spacer?.el.remove();
      spacer = null;
    }
    if (!rooms.size && heldHeight !== null) {
      content.style.height = heldHeight;
      heldHeight = null;
    }
  }

  /** Once nothing moves, as giving up room takes a layout and shortens the scroll under the finger. */
  function trimAtRest() {
    view!.clearTimeout(resting);
    if (!inset && rooms.size) resting = view!.setTimeout(() => Array.from(rooms.keys()).forEach(trimRoom), REST);
  }

  const onAreaScroll = () => trimAtRest();

  /* Making way --------------------------------------------------------------------------- */

  /** Safari can show an animation's first frame again as it ends, so this one's stopped ahead of its end. */
  function raise(lift: number, atOnce = false) {
    const to = lift ? `0px ${-lift}px` : '';
    if (!host || host.style.translate === to) return;
    const from = translateY(view!.getComputedStyle(host).translate);
    host.style.translate = to;
    slide?.cancel();
    slide = null;
    view!.clearTimeout(slideTimer);
    if (atOnce || reducedMotion() || !host.animate) return;
    const end = { translate: `0px ${-lift}px` };
    slide = host.animate([{ translate: `0px ${from}px`, easing: MOTION.easing }, { ...end, offset: 0.25 }, end], {
      duration: MOTION.duration * 4,
    });
    slideTimer = view!.setTimeout(() => slide?.cancel(), MOTION.duration * 1.5);
  }

  /** Where it's snapped to, whichever way it's moved. */
  const place = () => `${content.style.translate}|${Math.round(host?.scrollTop ?? 0)}`;

  /** As it's dragged or snaps further up, it keeps clear of the top of the screen. */
  function keepBelowTop() {
    if (!inset || !host) return;
    const lift = -translateY(host.style.translate);
    const sliding = translateY(view!.getComputedStyle(content).translate) - translateY(content.style.translate);
    // At another snap point, the field may be behind the keyboard after all.
    if (sliding && place() !== rested) schedule();
    if (!raised) return;
    const settled = translateY(view!.getComputedStyle(host).translate) + sliding;
    const spaceAbove = content.getBoundingClientRect().top - settled - viewport!.offsetTop - TOP_GAP;
    const most = Math.max(0, Math.min(inset, Math.round(spaceAbove)));
    // Back up only as it settles further down, not under the finger.
    if (most < lift - 1 || (sliding && most > lift + 1)) raise(most, !sliding);
  }

  /** Without `reveal`, what the user scrolled to is left alone. */
  function align(check = 0, reveal = true) {
    frame = 0;
    disguised?.();
    const field = focused();
    keepPage();
    let next = field ? covered() || expecting : 0;
    // The drawer's background reaches below it, so one a bit too high looks no different.
    if (next && next < inset && next >= inset - SLACK) next = inset;

    host = content.closest<HTMLElement>('[data-slot="drawer-viewport"]');
    if (!host) return;
    const started = !inset;
    if (started) {
      reveal = true;
      handsOff = false;
      view!.clearTimeout(resting);
    }
    inset = next;
    if (!next || !field) {
      raise(0);
      raised = false;
      trimAtRest();
      return;
    }

    // Everything is measured where it comes to rest, since the drawer may still be sliding.
    const lifted = translateY(view!.getComputedStyle(host).translate);
    const sliding = translateY(view!.getComputedStyle(content).translate) - translateY(content.style.translate);
    const settled = lifted + sliding;
    const visible = view!.innerHeight - next;
    rested = place();
    const spaceAbove = content.getBoundingClientRect().top - settled - viewport!.offsetTop - TOP_GAP;

    let area = scrollAreaOf(field);
    const rise = direction === 'bottom' && !host.hasAttribute('data-vaul-framed');
    const left = visible - ((area ?? content).getBoundingClientRect().top - settled);
    // Decided as the keyboard opens. A drawer that went up and down between fields would be a mess.
    if (rise && left < (started ? ENOUGH : BARELY)) raised = true;
    const lift = raised ? Math.max(0, Math.min(next, spaceAbove)) : 0;
    raise(lift);

    // Read again, as it only gets there over time when motion isn't reduced.
    const shift = -translateY(view!.getComputedStyle(host).translate) - sliding - lift;
    if (!area && (rooms.has(content) || field.getBoundingClientRect().bottom + shift > visible - GAP_ABOVE))
      area = content;
    if (!area) return;

    const hidden = area.getBoundingClientRect().bottom + shift - visible;
    if (hidden >= 1) makeRoom(area, hidden);
    // It has nothing to scroll, other than what a drawer clips.
    else if (area === content && !/auto|scroll/.test(view!.getComputedStyle(content).overflowY)) return;
    if (!reveal || handsOff) return;
    const box = area.getBoundingClientRect();
    const bottom = Math.min(box.bottom + shift, visible) - GAP_BELOW;
    const top = Math.max(box.top + shift, viewport!.offsetTop) + GAP_ABOVE;
    const rect = field.getBoundingClientRect();
    const over = rect.bottom + shift - bottom;
    const under = rect.top + shift - top;
    // A field taller than what's visible shows its top.
    const by = over > 0 ? Math.min(over, Math.max(0, under)) : Math.min(0, under);
    const end = Math.max(0, area.scrollHeight - area.clientHeight);
    const to = Math.round(Math.min(end, Math.max(0, area.scrollTop + by)));
    const underway =
      !check && goal?.area === area && Math.abs(goal.top - to) <= SLACK && Math.abs(to - area.scrollTop) > 1;
    if (underway && checking) return;
    goal = { area, top: to };
    if (Math.abs(to - area.scrollTop) > 1) {
      area.scrollTo({ top: to, behavior: reducedMotion() ? 'auto' : 'smooth' });
    }
    watch(area, check);
  }

  /** Scrolls again if the scroll stalled, and leaves one that's under way alone. */
  function watch(area: HTMLElement, check: number) {
    view!.clearTimeout(checking);
    checking = 0;
    if (check >= CHECKS) return;
    const seen = area.scrollTop;
    const look = (left: number, last: number) => {
      checking = view!.setTimeout(() => {
        checking = 0;
        const now = area.scrollTop;
        if (now !== last && left > 1) look(left - 1, now);
        else align(CHECKS - left + 1);
      }, CHECK_EVERY);
    };
    look(CHECKS - check, seen);
  }

  function schedule(reveal = true) {
    revealing ||= reveal;
    frame ||= view!.requestAnimationFrame(() => {
      const reveal = revealing;
      revealing = false;
      align(0, reveal);
    });
  }

  /** Keeps UI SDK from scrolling to the field as well, to somewhere slightly else. */
  function silence() {
    const field = focused();
    if (!field) return;
    const areas: HTMLElement[] = [];
    for (let node: HTMLElement | null = field; node; node = node === content ? null : node.parentElement) {
      if (Object.prototype.hasOwnProperty.call(node, 'scrollBy')) continue;
      node.scrollBy = () => {};
      areas.push(node);
    }
    if (!areas.length) return;
    let tries = 20;
    const release = () => {
      // In a drawer that's on the move, it waits for that to end.
      const moving = content
        .getAnimations?.()
        .some(({ playState, timeline }) => playState === 'running' && timeline === doc.timeline);
      if (moving && tries--) view!.setTimeout(release, 80);
      else
        view!.setTimeout(
          () => areas.forEach((area) => delete (area as Partial<HTMLElement>).scrollBy),
          tries < 20 ? 80 : 0,
        );
    };
    release();
  }

  /* Keeping Safari from moving the page ---------------------------------------------------- */

  /** Safari scrolls the page toward a focused field even while it's locked, drawer and all. */
  function keepPage() {
    if (!modal || !focused() || (view!.scrollX === pageX && view!.scrollY === pageY)) return;
    view!.scrollTo({ left: pageX, top: pageY, behavior: 'instant' as ScrollBehavior });
  }

  /** Has a field measure as if it's in plain view, so focusing it gives Safari no cause to scroll. */
  function disguise(field: HTMLElement) {
    disguised?.();
    const visible = view!.innerHeight - (covered() || expected() || view!.innerHeight * 0.45);
    const rect = field.getBoundingClientRect();
    let { top } = (scrollAreaOf(field) ?? content).getBoundingClientRect();
    // A short drawer is all behind the keyboard until it rises.
    if (top < viewport!.offsetTop || top + rect.height > visible) top = viewport!.offsetTop;
    const by = (top + visible - rect.top - rect.bottom) / 2;
    const { transition, opacity, transform } = field.style;
    Object.assign(field.style, { transition: 'none', opacity: '0', transform: `translateY(${by}px)` });
    disguised = () => {
      disguised = null;
      Object.assign(field.style, { transition, opacity, transform });
    };
  }

  const expected = () => learned.get(kindOf(focused()));

  function onTouchStart(event: TouchEvent) {
    const point = event.touches.length === 1 ? event.touches[0]! : null;
    touch = point && { x: point.clientX, y: point.clientY };
  }

  function onTouchEnd(event: TouchEvent) {
    const point = event.changedTouches[0];
    const start = touch;
    touch = null;
    if (!start || !point || !event.cancelable || event.defaultPrevented || viewport!.scale > 1.01) return;
    if (Math.hypot(point.clientX - start.x, point.clientY - start.y) > TAP_SLOP) return;
    const target = event.composedPath()[0];
    if (!(target instanceof HTMLElement)) return;
    const label = target.closest<HTMLLabelElement>('label');
    // A button in a label is pressed on its own.
    const inner = target.closest('a[href], button, input, select, textarea, [role="button"]');
    const control = inner && label?.contains(inner) ? null : label?.control;
    let field = isField(target) ? target : isField(control) ? control : null;
    while (field?.isContentEditable && field.parentElement?.isContentEditable) field = field.parentElement;
    if (!field || !owns(field) || field.matches(':disabled')) return;
    // Already typing in it: the tap places the caret.
    if (focused() === field && (covered() || expecting || !expected())) return;

    event.preventDefault();
    disguise(field);
    if (focused() === field) field.blur();
    field.focus({ preventScroll: true });
    disguised?.();
    // Preventing the touch also prevents the click.
    const Click = view!.PointerEvent ?? view!.MouseEvent;
    const { clientX, clientY } = point;
    target.dispatchEvent(new Click('click', { bubbles: true, cancelable: true, clientX, clientY, detail: 1, view }));
    // A label's click focuses its field once more, and Safari then forgets it's not to scroll.
    if (target !== field && focused() === field) field.focus({ preventScroll: true });
  }

  /* Listening ------------------------------------------------------------------------------ */

  function onPress(event: Event) {
    pressed = event.composedPath();
    // From here the finger has the scroll.
    view!.clearTimeout(checking);
    checking = 0;
  }

  /** From here on, what's in view is up to the user. */
  const onScrolledByHand = () => {
    if (inset) handsOff = true;
  };

  function onFocusIn(event: FocusEvent) {
    handsOff = false;
    const field = focused();
    if (field && !covered() && !inset) {
      // Focus moved by script may not open the keyboard; a press on the field or its label does.
      const labels = Array.from((field as HTMLInputElement).labels ?? []);
      const tapped = pressed.includes(event.composedPath()[0]!) || labels.some((label) => pressed.includes(label));
      if (tapped && expected() && view!.matchMedia('(any-pointer: coarse)').matches) {
        expecting = expected();
        view!.clearTimeout(waiting);
        waiting = view!.setTimeout(() => {
          // Zoomed in on the field, there's no telling.
          if (viewport!.scale > 1.01) return;
          expecting = 0;
          if (focused() && !covered()) learned.none = true;
          schedule();
        }, PATIENCE);
      }
    }
    schedule();
  }

  function onFocusOut(event: FocusEvent) {
    // The keyboard's own next and previous buttons focus a field with a scroll.
    if (isIOS() && covered() && isField(event.relatedTarget) && owns(event.relatedTarget) && !disguised) {
      disguise(event.relatedTarget);
    }
    schedule();
  }

  function onViewport() {
    silence();
    const now = focused() ? covered() : 0;
    if (now) {
      if (viewport!.offsetTop < 1) learned.set(kindOf(focused()), now);
      expecting = 0;
      view!.clearTimeout(waiting);
    }
    // Panning the page isn't the keyboard moving.
    const height = Math.round(viewport!.height);
    schedule(height !== reported);
    reported = height;
  }

  /** For the keyboard's own buttons, as iOS forgets how it was asked to focus. */
  const onFocus = (event: FocusEvent) => {
    if (disguised && isIOS() && event.target === focused()) focused()?.focus({ preventScroll: true });
  };

  const onFocusLanded = () => {
    disguised?.();
    silence();
  };

  silencers.add(silence);
  // On the window, to get to a tap before UI SDK does.
  if (isIOS()) {
    view.addEventListener('touchstart', onTouchStart, { capture: true, passive: true });
    view.addEventListener('touchend', onTouchEnd, { capture: true, passive: false });
  }
  view.addEventListener('focus', onFocus, true);
  view.addEventListener('focusin', onFocusLanded, true);
  view.addEventListener('scroll', keepPage);
  doc.addEventListener('pointerdown', onPress, { capture: true, passive: true });
  content.addEventListener('focusin', onFocusIn);
  content.addEventListener('focusout', onFocusOut);
  content.addEventListener('touchmove', onScrolledByHand, { passive: true });
  content.addEventListener('wheel', onScrolledByHand, { passive: true });
  viewport.addEventListener('resize', onViewport, true);
  viewport.addEventListener('scroll', onViewport, true);
  // It may get taller with the keyboard open, or be dragged to another snap point.
  const realign = () => {
    if (inset) schedule(false);
  };
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(realign);
  observer?.observe(content);
  const viewportElement = content.closest<HTMLElement>('[data-slot="drawer-viewport"]');
  const onRest = () => {
    if (inset) schedule(place() !== rested);
  };
  viewportElement?.addEventListener('scrollend', onRest);
  viewportElement?.addEventListener('scroll', keepBelowTop, { passive: true });
  const mover = typeof MutationObserver === 'undefined' ? null : new MutationObserver(keepBelowTop);
  mover?.observe(content, { attributes: true, attributeFilter: ['style'] });
  // A form that's replaced, by its success message say, takes the room along.
  const swapped = () => {
    if (rooms.size && madeFor && !madeFor.isConnected) Array.from(rooms.keys()).forEach(removeRoom);
  };
  const swaps = typeof MutationObserver === 'undefined' ? null : new MutationObserver(swapped);
  swaps?.observe(content, { childList: true, subtree: true });
  if (focused()) schedule();

  return () => {
    silencers.delete(silence);
    view.removeEventListener('touchstart', onTouchStart, true);
    view.removeEventListener('touchend', onTouchEnd, true);
    observer?.disconnect();
    mover?.disconnect();
    swaps?.disconnect();
    viewportElement?.removeEventListener('scrollend', onRest);
    viewportElement?.removeEventListener('scroll', keepBelowTop);
    view.removeEventListener('focus', onFocus, true);
    view.removeEventListener('focusin', onFocusLanded, true);
    view.removeEventListener('scroll', keepPage);
    doc.removeEventListener('pointerdown', onPress, true);
    content.removeEventListener('focusin', onFocusIn);
    content.removeEventListener('focusout', onFocusOut);
    content.removeEventListener('touchmove', onScrolledByHand);
    content.removeEventListener('wheel', onScrolledByHand);
    viewport.removeEventListener('resize', onViewport, true);
    viewport.removeEventListener('scroll', onViewport, true);
    view.clearTimeout(waiting);
    view.clearTimeout(checking);
    view.clearTimeout(resting);
    view.cancelAnimationFrame(frame);
    disguised?.();
    // It comes down as it leaves, rather than at once, and what's scrolled stays until it's gone.
    if (host?.style.translate && !reducedMotion()) content.animate?.(null, MOTION);
    raise(0);
    const clear = () => {
      view.clearTimeout(timer);
      leaving.delete(content);
      slide?.cancel();
      Array.from(rooms.keys()).forEach(removeRoom);
    };
    const timer = view.setTimeout(clear, 600);
    leaving.set(content, clear);
  };
}

/** Caps a drawer taller than the screen, like one sized in `vh` in Safari, whose top would be out of reach. */
export function capHeight(content: HTMLElement, direction: DrawerDirection) {
  if (direction !== 'bottom' && direction !== 'top') return () => {};
  const { maxHeight, minHeight, overflowY } = content.style;
  const fit = () => {
    const host = content.closest<HTMLElement>('[data-slot="drawer-viewport"]');
    if (!host || content.style.maxHeight !== maxHeight) return;
    // The scroll-snap driver's host reaches below the screen by its padding.
    let available = host.clientHeight - (parseFloat(getComputedStyle(host).paddingBottom) || 0);
    if (!available || content.offsetHeight <= available + 1) return;
    const style = getComputedStyle(content);
    if (style.boxSizing === 'content-box') {
      for (const part of ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'] as const) {
        available -= parseFloat(style[part]) || 0;
      }
    }
    content.style.maxHeight = `${available}px`;
    if (parseFloat(style.minHeight) > available) content.style.minHeight = `${available}px`;
    const scrolls = getComputedStyle(content).overflowY !== 'visible';
    if (!scrolls && content.scrollHeight > content.clientHeight + 1) content.style.overflowY = 'auto';
  };
  const refit = () => {
    Object.assign(content.style, { maxHeight, minHeight, overflowY });
    fit();
  };
  fit();
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
  observer?.observe(content);
  window.addEventListener('resize', refit);
  return () => {
    observer?.disconnect();
    window.removeEventListener('resize', refit);
    Object.assign(content.style, { maxHeight, minHeight, overflowY });
  };
}
