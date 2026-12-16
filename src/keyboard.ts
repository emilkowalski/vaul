import { isIOS, viewportOf } from './dom';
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

/**
 * Room to scroll a field near the end of what scrolls clear of the keyboard: padding at the bottom
 * of a scroll area, or a spacer in a drawer that scrolls itself. It only grows while the keyboard
 * is up, and gives back only what nothing is scrolled into, so nothing moves.
 */
function roomToScroll(content: HTMLElement, onScroll: () => void) {
  const view = content.ownerDocument.defaultView!;
  const rooms = new Map<HTMLElement, { own: number; restore: () => void }>();
  /** Extends what a drawer without a scroll area can scroll, as padding may only squeeze its layout. */
  let spacer: { el: HTMLElement; base: number } | null = null;
  let heldHeight: string | null = null;

  function make(area: HTMLElement, amount: number) {
    rooms.forEach((_, other) => other !== area && trim(other));
    let room = rooms.get(area);
    if (!room) {
      // Held at its height, so a drawer sized by its content doesn't grow by the room.
      if (heldHeight === null) {
        heldHeight = content.style.height;
        content.style.height = view.getComputedStyle(content).height;
      }
      const { paddingBottom, overflowY, overflowAnchor, height, boxSizing } = area.style;
      const tall = area.offsetHeight;
      room = {
        own: parseFloat(view.getComputedStyle(area).paddingBottom) || 0,
        restore: () => Object.assign(area.style, { paddingBottom, overflowY, overflowAnchor, height, boxSizing }),
      };
      rooms.set(area, room);
      // A drawer with nothing to scroll gets to scroll itself.
      if (area === content) area.style.overflowY = 'auto';
      // One sized by what's in it would grow instead of scrolling.
      else Object.assign(area.style, { height: `${tall}px`, boxSizing: 'border-box' });
      area.style.overflowAnchor = 'none';
      area.addEventListener('scroll', onScroll, { passive: true });
    }
    if (area !== content) {
      // Only ever more of it, or what's scrolled would be pulled back as the keyboard's height comes in.
      const now = parseFloat(area.style.paddingBottom) || 0;
      area.style.paddingBottom = `${Math.max(now, room.own + Math.ceil(amount))}px`;
      return;
    }
    if (!spacer) {
      const el = content.ownerDocument.createElement('div');
      el.setAttribute('aria-hidden', 'true');
      el.style.cssText = 'position:absolute;top:0;left:0;width:1px;pointer-events:none;visibility:hidden';
      spacer = { el, base: content.scrollHeight };
      content.append(el);
    }
    const now = parseFloat(spacer.el.style.height) || 0;
    spacer.el.style.height = `${Math.max(now, spacer.base + Math.ceil(amount))}px`;
  }

  /** Keeps only the room that's scrolled into, so nothing moves. */
  function trim(area: HTMLElement) {
    const room = rooms.get(area);
    if (!room) return;
    if (area === content && spacer) {
      const end = area.scrollTop + area.clientHeight;
      if (area.scrollTop <= 0) remove(area);
      else spacer.el.style.height = `${Math.min(parseFloat(spacer.el.style.height), Math.max(end, spacer.base))}px`;
      return;
    }
    const spare = area.scrollHeight - area.clientHeight - area.scrollTop;
    const left = parseFloat(area.style.paddingBottom) - room.own - spare;
    if (left < 1 || area.scrollTop <= 0) remove(area);
    else if (spare > 0) area.style.paddingBottom = `${room.own + left}px`;
  }

  function remove(area: HTMLElement) {
    area.removeEventListener('scroll', onScroll);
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

  return {
    make,
    has: (area: HTMLElement) => rooms.has(area),
    get size() {
      return rooms.size;
    },
    trimAll: () => Array.from(rooms.keys()).forEach(trim),
    removeAll: () => Array.from(rooms.keys()).forEach(remove),
  };
}

/** The scroll area a field is in, within the drawer: the nearest one with something to scroll. */
function scrollAreaOf(field: HTMLElement, content: HTMLElement, hasRoom: (area: HTMLElement) => boolean) {
  const view = content.ownerDocument.defaultView!;
  let area: HTMLElement | null = null;
  for (let node: HTMLElement | null = field.parentElement; node; node = node.parentElement) {
    if (/auto|scroll/.test(view.getComputedStyle(node).overflowY)) {
      area = node;
      // Rather than one with nothing to scroll, like a row that only scrolls sideways.
      if (hasRoom(node) || node.scrollHeight > node.clientHeight + 1) break;
    }
    if (node === content) break;
  }
  return area;
}

export function followKeyboard(content: HTMLElement, direction: DrawerDirection, modal: boolean) {
  const doc = content.ownerDocument;
  const view = doc.defaultView;
  const viewport = view?.visualViewport;
  if (!view || !viewport) return () => {};

  leaving.get(content)?.();
  const pageX = view.scrollX;
  const pageY = view.scrollY;
  const chromeOnIOS = /CriOS\//.test(view.navigator.userAgent);
  /**
   * What only Chrome on iOS needs. Unlike Safari, it can resize the page for the keyboard, so while
   * a field is focused the drawer is held in a fixed frame: `releaseFrame` lets go of a long form's,
   * `releaseDock` of a short drawer docked at the bottom. It can also hide the keyboard, or give the
   * window focus back, without moving focus off the field.
   */
  const chrome = {
    /** The page's size without the keyboard. */
    layoutHeight: view.innerHeight,
    layoutWidth: view.innerWidth,
    releaseFrame: null as ((force?: boolean) => void) | null,
    releaseDock: null as (() => void) | null,
    pendingOverlay: 0,
    keyboardSeen: false,
    dockKeyboardSeen: false,
    /** The field the window's focus came back to. */
    resumedField: null as HTMLElement | null,
    dismissal: 0,
  };
  const keyboardResizesLayout = () =>
    chromeOnIOS && !chrome.releaseFrame && chrome.layoutHeight - view.innerHeight >= MIN_KEYBOARD;
  const frameHeight = () => (chrome.releaseFrame ? chrome.layoutHeight : view.innerHeight);
  /** How much of the screen's bottom the drawer is making way for. */
  let inset = 0;
  let raised = false;
  let rested = '';
  let expecting = 0;
  let waiting = 0;
  let frame = 0;
  let checking = 0;
  let scrollFrame = 0;
  let switchingField = false;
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
  const room = roomToScroll(content, () => trimAtRest());
  /** The field the room was made for. */
  let madeFor: HTMLElement | null = null;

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
    if (viewport.scale > 1.01 || keyboardResizesLayout()) return 0;
    const height = Math.round(frameHeight() - viewport.offsetTop - viewport.height);
    return height < MIN_KEYBOARD ? 0 : height;
  };

  const areaOf = (field: HTMLElement) => scrollAreaOf(field, content, room.has);

  const reducedMotion = () => view.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** Once nothing moves, as giving up room takes a layout and shortens the scroll under the finger. */
  function trimAtRest() {
    view!.clearTimeout(resting);
    if (inset || (!room.size && !chrome.releaseFrame)) return;
    resting = view!.setTimeout(() => {
      room.trimAll();
      if (chrome.releaseFrame && !room.size && !focused()) {
        chrome.releaseFrame(true);
        chrome.layoutHeight = view!.innerHeight;
      }
    }, REST);
  }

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
    if (chrome.pendingOverlay && field && !chrome.releaseFrame && !keyboardResizesLayout()) return;
    keepPage();
    let next = field ? covered() || expecting : 0;
    // The drawer's background reaches below it, so one a bit too high looks no different.
    if (next && next < inset && next >= inset - SLACK) next = inset;

    host = viewportOf(content);
    if (!host) return;
    const followsLayout = keyboardResizesLayout();
    const started = !inset && !followsLayout;
    if (started) {
      reveal = true;
      view!.clearTimeout(resting);
    }
    inset = next;
    if ((!next && !followsLayout) || !field) {
      stopScroll();
      raise(0, followsLayout);
      raised = false;
      trimAtRest();
      return;
    }

    // Everything is measured where it comes to rest, since the drawer may still be sliding.
    const lifted = translateY(view!.getComputedStyle(host).translate);
    const sliding = translateY(view!.getComputedStyle(content).translate) - translateY(content.style.translate);
    const settled = lifted + sliding;
    const visible = frameHeight() - next;
    rested = place();
    const spaceAbove = content.getBoundingClientRect().top - settled - viewport!.offsetTop - TOP_GAP;

    let area = areaOf(field);
    const rise = direction === 'bottom' && !host.hasAttribute('data-vaul-framed');
    if (area && area !== content && rise && !followsLayout) {
      const available = visible - area.getBoundingClientRect().top + settled + Math.max(0, Math.min(next, spaceAbove));
      if (available < field.offsetHeight && area.scrollHeight <= area.clientHeight + 1) area = content;
    }
    const left = visible - ((area ?? content).getBoundingClientRect().top - settled);
    // Decided as the keyboard opens. A drawer that went up and down between fields would be a mess.
    const canRead = area && left >= BARELY && spaceAbove < GAP_ABOVE;
    if (followsLayout) raised = false;
    else if (rise && !canRead && left < (started ? ENOUGH : BARELY)) raised = true;
    const lift = raised ? Math.max(0, Math.min(next, spaceAbove)) : 0;
    raise(lift, followsLayout);

    // Read again, as it only gets there over time when motion isn't reduced.
    const shift = -translateY(view!.getComputedStyle(host).translate) - sliding - lift;
    if (!area && (room.has(content) || field.getBoundingClientRect().bottom + shift > visible - GAP_ABOVE))
      area = content;
    if (!area) return;

    const hidden = area.getBoundingClientRect().bottom + shift - visible;
    if (hidden >= 1 && !followsLayout) {
      madeFor = field;
      room.make(area, hidden);
    }
    // It has nothing to scroll, other than what a drawer clips.
    else if (area === content && !/auto|scroll/.test(view!.getComputedStyle(content).overflowY)) return;
    if (!reveal || handsOff) return;
    const box = area.getBoundingClientRect();
    const edge = Math.min(box.bottom + shift, visible);
    const bottom = edge - GAP_BELOW;
    const rect = field.getBoundingClientRect();
    const start = Math.max(box.top + shift, viewport!.offsetTop);
    const top = start + Math.min(GAP_ABOVE, Math.max(0, edge - start - rect.height));
    if ((chrome.releaseFrame || isIOS()) && rect.top + shift >= top && rect.bottom + shift <= edge - GAP_ABOVE) {
      if (switchingField) stopScroll();
      return;
    }
    const over = rect.bottom + shift - bottom;
    const under = rect.top + shift - top;
    // A field taller than what's visible shows its top.
    const by = over > 0 ? Math.min(over, Math.max(0, under)) : Math.min(0, under);
    const end = Math.max(0, area.scrollHeight - area.clientHeight);
    const to = Math.round(Math.min(end, Math.max(0, area.scrollTop + by)));
    // Chromium can commit another smooth-scroll sample after an instant stop.
    // Own the next frame so a drag can cancel it before it moves the field.
    if (chrome.releaseFrame || !isIOS()) {
      if (scrollFrame && goal?.area === area && Math.abs(goal.top - to) <= 1) return;
      if (scrollFrame) view!.cancelAnimationFrame(scrollFrame);
      scrollFrame = 0;
      goal = { area, top: to };
      const from = area.scrollTop;
      if (Math.abs(to - from) <= 1) {
        switchingField = false;
        return;
      }
      const start = view!.performance.now();
      const move = (time: number) => {
        const progress = Math.max(0, Math.min(1, (time - start) / MOTION.duration));
        area.scrollTo({ top: to + (from - to) * (1 - progress) ** 3, behavior: 'instant' });
        scrollFrame = progress < 1 ? view!.requestAnimationFrame(move) : 0;
        if (!scrollFrame) switchingField = false;
      };
      if (reducedMotion()) move(start + MOTION.duration);
      else scrollFrame = view!.requestAnimationFrame(move);
      return;
    }
    const underway =
      !check && goal?.area === area && Math.abs(goal.top - to) <= SLACK && Math.abs(to - area.scrollTop) > 1;
    if (underway && checking) return;
    goal = { area, top: to };
    if (Math.abs(to - area.scrollTop) > 1) {
      area.scrollTo({ top: to, behavior: reducedMotion() ? 'instant' : 'smooth' });
    }
    watch(area, check);
  }

  function stopScroll() {
    if (checking && goal) {
      view!.clearTimeout(checking);
      checking = 0;
      const { area, top } = goal;
      if (Math.abs(area.scrollTop - top) > 1) area.scrollTo({ top: area.scrollTop, behavior: 'instant' });
    }
    if (scrollFrame) view!.cancelAnimationFrame(scrollFrame);
    scrollFrame = 0;
    switchingField = false;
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
  function disguise(field: HTMLElement, restoreOnFocus = false) {
    disguised?.();
    const visible = view!.innerHeight - (covered() || expected() || view!.innerHeight * 0.45);
    const rect = field.getBoundingClientRect();
    let { top } = (areaOf(field) ?? content).getBoundingClientRect();
    // A short drawer is all behind the keyboard until it rises.
    if (top < viewport!.offsetTop || top + rect.height > visible) top = viewport!.offsetTop;
    const by = (top + visible - rect.top - rect.bottom) / 2;
    const { transition, opacity, transform } = field.style;
    Object.assign(field.style, { transition: 'none', opacity: '0', transform: `translateY(${by}px)` });
    const restore = () => {
      if (restoreOnFocus) field.removeEventListener('focus', restore);
      disguised = null;
      Object.assign(field.style, { transition, opacity, transform });
    };
    disguised = restore;
    if (restoreOnFocus) field.addEventListener('focus', restore, { once: true });
  }

  const expected = () => (chromeOnIOS ? 0 : learned.get(kindOf(focused())));

  function onTouchStart(event: TouchEvent) {
    const point = event.touches.length === 1 ? event.touches[0]! : null;
    touch = point && { x: point.clientX, y: point.clientY };
  }

  function onTouchEnd(event: TouchEvent) {
    const point = event.changedTouches[0];
    const start = touch;
    touch = null;
    if (!start || !point || !event.cancelable || event.defaultPrevented || viewport!.scale > 1.01) return;
    const target = event.composedPath()[0];
    if (!(target instanceof HTMLElement)) return;
    if (Math.hypot(point.clientX - start.x, point.clientY - start.y) > TAP_SLOP) {
      if (
        (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) &&
        owns(target) &&
        target !== doc.activeElement &&
        !Object.prototype.hasOwnProperty.call(target, 'focus') &&
        target.focus === HTMLElement.prototype.focus
      ) {
        const restore = () => {
          doc.removeEventListener('touchend', restore, true);
          if (target.focus === skipDragFocus) delete (target as Partial<HTMLElement>).focus;
        };
        const skipDragFocus = (options?: FocusOptions) => {
          restore();
          if (!options?.preventScroll) target.focus(options);
        };
        target.focus = skipDragFocus;
        doc.addEventListener('touchend', restore, true);
        view!.setTimeout(restore, 0);
      }
      return;
    }
    const label = target.closest<HTMLLabelElement>('label');
    // A button in a label is pressed on its own.
    const inner = target.closest('a[href], button, input, select, textarea, [role="button"]');
    const control = inner && label?.contains(inner) ? null : label?.control;
    let field = isField(target) ? target : isField(control) ? control : null;
    while (field?.isContentEditable && field.parentElement?.isContentEditable) field = field.parentElement;
    if (!field || !owns(field) || field.matches(':disabled')) return;
    // Already typing in it: the tap places the caret.
    if (focused() === field) {
      if (covered() || expecting || keyboardResizesLayout()) return;
      handsOff = false;
      // Chrome can return focus to the page without opening the keyboard. Give the
      // next tap a real focus change instead of treating it as caret placement.
      if (chrome.resumedField === field) content.focus({ preventScroll: true });
      else if (chromeOnIOS ? chrome.releaseDock || !chrome.keyboardSeen : !expected()) return;
    }

    // A hidden keyboard can leave the old field active. Chrome still needs
    // the trusted click to reopen it when tapping a different field.
    const nativeTap =
      chromeOnIOS &&
      (chrome.dockKeyboardSeen || chrome.keyboardSeen || !doc.hasFocus()) &&
      target === field &&
      !covered() &&
      !keyboardResizesLayout();
    if (!nativeTap) event.preventDefault();
    disguise(field);
    if (focused() === field) field.blur();
    field.focus({ preventScroll: true });
    disguised?.();
    if (nativeTap) return;
    // Preventing the touch also prevents the click.
    const Click = view!.PointerEvent ?? view!.MouseEvent;
    const { clientX, clientY } = point;
    target.dispatchEvent(new Click('click', { bubbles: true, cancelable: true, clientX, clientY, detail: 1, view }));
    // A label's click focuses its field once more, and Safari then forgets it's not to scroll.
    if (target !== field && focused() === field) field.focus({ preventScroll: true });
  }

  /* Listening ------------------------------------------------------------------------------ */

  function onPress(event: Event) {
    view!.clearTimeout(chrome.dismissal);
    stopScroll();
    pressed = event.composedPath();
  }

  /** From here on, what's in view is up to the user. */
  const onScrolledByHand = () => {
    stopScroll();
    if (inset || focused()) handsOff = true;
  };

  function holdFormFrame(field: HTMLElement) {
    if (!chromeOnIOS || chrome.releaseFrame || chrome.releaseDock || keyboardResizesLayout() || direction !== 'bottom')
      return;
    const container = viewportOf(content);
    if (!container) return;
    if (
      content.dataset.driver === 'scroll-snap' &&
      content.dataset.vaulSnapPoints === 'false' &&
      !container.hasAttribute('data-vaul-framed') &&
      content.offsetHeight + TOP_GAP <= view!.innerHeight / 2
    ) {
      const { height } = container.style;
      container.style.height = view!.getComputedStyle(container).height;
      container.dataset.vaulKeyboardFrame = 'bottom';
      chrome.releaseDock = () => {
        view!.clearTimeout(chrome.dismissal);
        delete container.dataset.vaulKeyboardFrame;
        container.style.height = height;
        chrome.releaseDock = null;
      };
      return;
    }
    const area = areaOf(field);
    if (!area || area.clientHeight < view!.innerHeight * 0.6) return;
    chrome.layoutHeight = view!.innerHeight;
    const height = container.style.height;
    container.style.height = view!.getComputedStyle(container).height;
    container.dataset.vaulKeyboardFrame = 'top';
    chrome.releaseFrame = (force = false) => {
      if (!force && (view!.innerHeight < chrome.layoutHeight - 1 || focused())) return;
      delete container.dataset.vaulKeyboardFrame;
      container.style.height = height;
      chrome.releaseFrame = null;
    };
  }

  function onFocusIn(event: FocusEvent) {
    handsOff = false;
    const field = focused();
    if (field) holdFormFrame(field);
    switchingField = !!field && !!chrome.releaseFrame && !!covered();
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
    pressed = [];
    schedule();
  }

  function onFocusOut(event: FocusEvent) {
    chrome.resumedField = null;
    if (!isField(event.relatedTarget) || !owns(event.relatedTarget)) {
      chrome.keyboardSeen = false;
      view!.clearTimeout(waiting);
      expecting = 0;
      chrome.releaseFrame?.();
      if (!keyboardResizesLayout()) chrome.releaseDock?.();
    }
    // The keyboard's own next and previous buttons focus a field with a scroll.
    // iOS can retarget a tap just outside an input from its wrapper to the
    // field. The first notice we get is the drawer losing focus to that field.
    if (
      isIOS() &&
      !disguised &&
      isField(event.relatedTarget) &&
      owns(event.relatedTarget) &&
      (covered() || (chromeOnIOS && event.target === content && viewport!.scale <= 1.01))
    ) {
      disguise(event.relatedTarget);
    }
    schedule();
  }

  function finishDockDismissal() {
    view!.clearTimeout(chrome.dismissal);
    if (
      (!chrome.keyboardSeen && !!focused()) ||
      viewport!.scale > 1.01 ||
      viewport!.offsetTop ||
      chrome.layoutHeight - Math.min(view!.innerHeight, viewport!.height) >= MIN_KEYBOARD
    )
      return;
    const field = focused();
    // The toolbar can pause short of its final height. Releasing the fixed
    // frame there changes the overlay's scroll timeline mid-dismissal.
    chrome.dismissal = view!.setTimeout(
      () => {
        if (field !== focused() || touch || covered() || keyboardResizesLayout()) return;
        chrome.dockKeyboardSeen = true;
        chrome.layoutHeight = view!.innerHeight;
        if (field) content.focus({ preventScroll: true });
        else chrome.releaseDock?.();
      },
      Math.abs(chrome.layoutHeight - view!.innerHeight) <= 1 ? 80 : 350,
    );
  }

  function onViewport() {
    silence();
    const now = focused() ? covered() : 0;
    const height = Math.round(viewport!.height);
    if (chromeOnIOS) {
      if (focused() && viewport!.scale <= 1.01 && chrome.layoutHeight - height >= MIN_KEYBOARD) {
        chrome.keyboardSeen = true;
        chrome.resumedField = null;
      }
      view!.clearTimeout(chrome.pendingOverlay);
      chrome.pendingOverlay = 0;
      if (chrome.releaseDock) finishDockDismissal();
      if (chrome.releaseDock && keyboardResizesLayout() && !inset) return;
      if (chrome.releaseFrame && height > reported && !switchingField) stopScroll();
      // Docked drawers already have a fixed snap range. Move on the first
      // keyboard report, then hand off to layout if Chrome resizes the page.
      if (!chrome.releaseFrame && !chrome.releaseDock && now && !inset) {
        chrome.pendingOverlay = view!.setTimeout(() => {
          chrome.pendingOverlay = 0;
          schedule();
        }, CHECK_EVERY);
      }
    }
    if (now) {
      if (!chromeOnIOS && viewport!.offsetTop < 1) learned.set(kindOf(focused()), now);
      expecting = 0;
      view!.clearTimeout(waiting);
    }
    // Panning the page isn't the keyboard moving.
    schedule(chrome.releaseFrame && !switchingField ? height < reported : height !== reported);
    reported = height;
  }

  function onLayoutResize() {
    if (chrome.layoutWidth !== view!.innerWidth) {
      chrome.keyboardSeen = false;
      chrome.dockKeyboardSeen = false;
      chrome.layoutWidth = view!.innerWidth;
      chrome.layoutHeight = view!.innerHeight;
      stopScroll();
      chrome.releaseFrame?.(true);
      chrome.releaseDock?.();
      room.removeAll();
      inset = 0;
      raised = false;
      schedule();
      return;
    }
    if (chrome.releaseDock) {
      if (keyboardResizesLayout() && focused()) chrome.keyboardSeen = true;
      finishDockDismissal();
      if (
        view!.innerHeight < content.offsetHeight + TOP_GAP ||
        (!focused() && view!.innerHeight >= chrome.layoutHeight - 1)
      ) {
        chrome.releaseDock();
      } else if (!inset) {
        view!.clearTimeout(chrome.pendingOverlay);
        chrome.pendingOverlay = 0;
        return;
      }
    }
    chrome.releaseFrame?.();
    if (chrome.releaseFrame) {
      trimAtRest();
      return;
    }
    if (keyboardResizesLayout()) {
      view!.clearTimeout(chrome.pendingOverlay);
      chrome.pendingOverlay = 0;
    }
    if (!focused()) chrome.layoutHeight = view!.innerHeight;
    else schedule();
  }

  /** For the keyboard's own buttons, as iOS forgets how it was asked to focus. */
  const onFocus = (event: FocusEvent) => {
    if (
      event.target === view &&
      chromeOnIOS &&
      (chrome.releaseDock || chrome.releaseFrame) &&
      !covered() &&
      !keyboardResizesLayout() &&
      viewport!.scale <= 1.01
    ) {
      const field = focused();
      if (field) {
        // Window focus precedes a second field focus with no focusin. Restore at
        // the field itself so Chrome can hit-test the native click in this task.
        chrome.resumedField = field;
        disguise(field, true);
        schedule(false);
      }
      return;
    }
    if (disguised && isIOS() && event.target === focused()) focused()?.focus({ preventScroll: true });
  };

  // Chrome restores window focus between touchend and mousedown. Its default
  // mouse action pans the page to the old field position before the keyboard
  // resizes it. Reaffirm focus in the trusted event without blurring the field.
  function onMouseDown(event: MouseEvent) {
    const field = chrome.resumedField;
    chrome.resumedField = null;
    if (!field || event.target !== field || focused() !== field || event.defaultPrevented || covered()) return;
    event.preventDefault();
    disguise(field);
    field.focus({ preventScroll: true });
    disguised?.();
  }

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
  if (chromeOnIOS) {
    view.addEventListener('resize', onLayoutResize);
    view.addEventListener('mousedown', onMouseDown, true);
  }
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
  const viewportElement = viewportOf(content);
  const onRest = () => {
    if (inset) schedule(place() !== rested);
  };
  viewportElement?.addEventListener('scrollend', onRest);
  viewportElement?.addEventListener('scroll', keepBelowTop, { passive: true });
  const mover = typeof MutationObserver === 'undefined' ? null : new MutationObserver(keepBelowTop);
  mover?.observe(content, { attributes: true, attributeFilter: ['style'] });
  // A form that's replaced, by its success message say, takes the room along.
  const swapped = () => {
    if (room.size && madeFor && !madeFor.isConnected) room.removeAll();
  };
  const swaps = typeof MutationObserver === 'undefined' ? null : new MutationObserver(swapped);
  swaps?.observe(content, { childList: true, subtree: true });
  if (focused()) schedule();

  return () => {
    silencers.delete(silence);
    view.removeEventListener('mousedown', onMouseDown, true);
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
    if (chromeOnIOS) view.removeEventListener('resize', onLayoutResize);
    doc.removeEventListener('pointerdown', onPress, true);
    content.removeEventListener('focusin', onFocusIn);
    content.removeEventListener('focusout', onFocusOut);
    content.removeEventListener('touchmove', onScrolledByHand);
    content.removeEventListener('wheel', onScrolledByHand);
    viewport.removeEventListener('resize', onViewport, true);
    viewport.removeEventListener('scroll', onViewport, true);
    view.clearTimeout(waiting);
    view.clearTimeout(chrome.dismissal);
    view.clearTimeout(chrome.pendingOverlay);
    view.clearTimeout(checking);
    view.clearTimeout(resting);
    view.cancelAnimationFrame(frame);
    stopScroll();
    disguised?.();
    // It comes down as it leaves, rather than at once, and what's scrolled stays until it's gone.
    if (host?.style.translate && !reducedMotion()) content.animate?.(null, MOTION);
    raise(0);
    const clear = () => {
      chrome.releaseFrame?.(true);
      chrome.releaseDock?.();
      view.clearTimeout(timer);
      leaving.delete(content);
      slide?.cancel();
      room.removeAll();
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
    const host = viewportOf(content);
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
    if (content.parentElement?.hasAttribute('data-vaul-keyboard-frame')) return;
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
