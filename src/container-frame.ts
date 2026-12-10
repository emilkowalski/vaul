import type * as React from 'react';

/**
 * UI SDK always shows a drawer in the browser's top layer, which no element can clip or position.
 * In v1, `container` only moved the drawer in the DOM, and where it showed came from its own CSS:
 * `position: absolute` kept it inside a positioned container, like a phone frame on a docs page,
 * while `position: fixed` still covered the screen. To keep that, an overlay or drawer styled
 * `absolute` is pinned over the container's box and clipped to its rounded corners, and follows
 * it as it moves or resizes.
 */

/** Whether an element's own CSS places it `absolute`, before Vaul's reset of the drawer's. */
export function wantsContainerBox(el: HTMLElement) {
  el.setAttribute('data-vaul-measuring', '');
  const position = getComputedStyle(el).position;
  el.removeAttribute('data-vaul-measuring');
  return position === 'absolute';
}

const FRAMED = 'data-vaul-framed';

export function frameToContainer(container: HTMLElement, elements: () => Array<HTMLElement | null | undefined>) {
  const view = container.ownerDocument.defaultView ?? window;
  let frame = 0;
  let framed: HTMLElement[] = [];

  const update = () => {
    frame = 0;
    const rect = container.getBoundingClientRect();
    const radius = view.getComputedStyle(container).borderRadius || '0px';
    const next = elements().filter((el): el is HTMLElement => !!el);
    framed.filter((el) => !next.includes(el)).forEach(unframe);
    framed = next;
    for (const el of next) {
      el.setAttribute(FRAMED, '');
      el.style.setProperty('--vaul-frame-top', `${rect.top}px`);
      el.style.setProperty('--vaul-frame-left', `${rect.left}px`);
      el.style.setProperty('--vaul-frame-width', `${rect.width}px`);
      el.style.setProperty('--vaul-frame-height', `${rect.height}px`);
      el.style.setProperty('--vaul-frame-radius', radius);
    }
  };
  const schedule = () => {
    if (!frame) frame = view.requestAnimationFrame(update);
  };

  update();
  const resize = new ResizeObserver(schedule);
  resize.observe(container);
  view.addEventListener('resize', schedule);
  view.addEventListener('scroll', schedule, { capture: true, passive: true });

  return () => {
    view.cancelAnimationFrame(frame);
    resize.disconnect();
    view.removeEventListener('resize', schedule);
    view.removeEventListener('scroll', schedule, true);
    framed.forEach(unframe);
  };
}

function unframe(el: HTMLElement) {
  el.removeAttribute(FRAMED);
  ['top', 'left', 'width', 'height', 'radius'].forEach((key) => el.style.removeProperty(`--vaul-frame-${key}`));
}

type Side = 'top' | 'right' | 'bottom' | 'left';
const CROSS: Record<Side, [Side, Side]> = {
  top: ['left', 'right'],
  bottom: ['left', 'right'],
  left: ['top', 'bottom'],
  right: ['top', 'bottom'],
};

const OPPOSITE: Record<Side, Side> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

/**
 * v1 drawers were placed by their own `position: fixed` and insets, so a floating drawer like
 * `fixed bottom-8 right-8 w-[400px]` sat 32px off the bottom and right edges. Vaul's stylesheet
 * resets those insets so UI SDK's viewport can place the drawer; this carries them over as
 * margins instead: the gap from the edge the drawer comes from, and its offsets along that edge.
 * `inline` is the drawer's own `style`. Returns a function that puts the element's own margins back, or `null` when the drawer isn't
 * placed by insets at all.
 */
export function keepInsets(el: HTMLElement, side: Side, inline: React.CSSProperties = {}): (() => void) | null {
  // Without a layout box, computed insets keep `auto` instead of resolving to pixels. A hidden
  // shallow copy is measured, with the same classes and inline style in the same place, because
  // hiding the drawer itself would restart every CSS animation inside it.
  // It keeps the id, for styles written against it; it's gone before anything else can see it.
  const copy = el.cloneNode(false) as HTMLElement;
  copy.setAttribute('data-vaul-measuring', 'insets');
  copy.setAttribute('aria-hidden', 'true');
  // The scroll-snap driver writes its own over these, so the app's inline ones are put back.
  if (el.dataset.driver === 'scroll-snap') {
    const css = (value: string | number = '') => (typeof value === 'number' ? `${value}px` : value);
    for (const property of ['position', 'top', 'left', 'right'] as const) copy.style.removeProperty(property);
    if (inline.inset !== undefined) copy.style.inset = css(inline.inset);
    for (const property of ['position', 'top', 'left', 'right'] as const) {
      if (inline[property] !== undefined) copy.style[property] = css(inline[property]);
    }
  }
  el.after(copy);
  const style = getComputedStyle(copy);
  const placed = style.position === 'fixed' || style.position === 'absolute';
  const insets = { top: style.top, right: style.right, bottom: style.bottom, left: style.left };
  const vertical = side === 'top' || side === 'bottom';
  // Unresolved too, so `auto` still shows: a drawer centered with auto margins, or sized by both insets.
  const centered = vertical
    ? style.marginLeft === 'auto' && style.marginRight === 'auto'
    : style.marginTop === 'auto' && style.marginBottom === 'auto';
  const sizedByInsets = (vertical ? style.height : style.width) === 'auto';
  const crossSizedByInsets = (vertical ? style.width : style.height) === 'auto';
  const minimum = vertical ? style.minHeight : style.minWidth;
  // An auto margin on its own edge did nothing for a fixed drawer, but would push a flex item away.
  const autoAtEdge = style.getPropertyValue(`margin-${side}`) === 'auto';
  // With `content-box`, a size leaves out padding and borders, so those come off it too.
  const contentBox = style.boxSizing === 'content-box';
  const edges = contentBox
    ? vertical
      ? [style.paddingLeft, style.paddingRight, style.borderLeftWidth, style.borderRightWidth]
      : [style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth]
    : [];
  const ownMargin = style.marginBottom === 'auto' ? '0px' : style.marginBottom;
  const ownEdges = [style.paddingTop, style.paddingBottom, style.borderTopWidth, style.borderBottomWidth];
  // Vertical percentages resolve against the height, but vertical margins against the width, so
  // those become pixels: a probe with the inset as its height, in the same containing block.
  for (const key of ['top', 'bottom'] as const) {
    if (!placed || !insets[key].includes('%')) continue;
    const probe = el.ownerDocument.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText = `position:${style.position};top:0;left:0;width:0;height:${insets[key]};visibility:hidden;pointer-events:none`;
    copy.after(probe);
    insets[key] = getComputedStyle(probe).height;
    probe.remove();
  }
  copy.remove();
  // The scroll-snap driver doesn't see a bottom margin; the stylesheet makes the gap from this.
  const gap =
    side === 'bottom'
      ? placed && insets.bottom !== 'auto'
        ? `calc(${insets.bottom} + ${ownMargin})`
        : ownMargin
      : '0px';
  if (side === 'bottom') el.style.setProperty('--vaul-gap', gap);
  if (!placed) return null;

  // An offset worth carrying over: not `auto` or zero.
  const offset = (key: Side) => insets[key] !== 'auto' && insets[key] !== '0px';
  const margins: Partial<Record<Side, string>> = {};
  if (offset(side)) margins[side] = insets[side];
  else if (autoAtEdge) margins[side] = '0px';
  // With both ends set and no size of its own, the drawer spans between them, as in v1.
  const opposite = OPPOSITE[side];
  const spans = sizedByInsets && insets[opposite] !== 'auto';
  if (spans) margins[opposite] = insets[opposite];
  // A fixed drawer's margin on the far side, like the common `mt-24`, did nothing in v1, since its
  // attached edge placed it. In a flex box it would make the drawer shorter.
  else if (insets[opposite] === 'auto') margins[opposite] = '0px';
  const [start, end] = CROSS[side];
  // Across, an offset or a single anchored side (like `right-0` on a narrow drawer) places it.
  // Auto margins on both sides keep centering it instead.
  if (!centered && (offset(start) || offset(end) || (insets[start] === 'auto') !== (insets[end] === 'auto'))) {
    // `auto` on the other side pushes the drawer against the offset one, as the inset did.
    margins[start] = insets[start];
    margins[end] = insets[end];
  }

  const properties: Array<[string, string]> = Object.entries(margins).map(([key, value]) => [`margin-${key}`, value!]);
  if (spans) {
    properties.push(['flex-grow', '1']);
    // The scroll-snap driver's viewport is a scroller rather than a flex box.
    if (vertical && el.dataset.driver === 'scroll-snap') {
      const less = [insets.top, insets.bottom, ...(contentBox ? ownEdges : [])];
      properties.push(['height', `calc(100%${less.map((value) => ` - ${value}`).join('')})`]);
    }
    // Without its own minimum, a flex item won't shrink below its content, so tall content would
    // push it past the top inset instead of scrolling inside it.
    if (minimum === 'auto' || minimum === '0px') properties.push([vertical ? 'min-height' : 'min-width', '0px']);
  }
  // Centered with both sides set and no size across: as wide as the space between, as in v1, so
  // a `max-w-*` caps it, rather than shrinking to its content.
  if (centered && crossSizedByInsets && insets[start] !== 'auto' && insets[end] !== 'auto') {
    const less = [insets[start], insets[end], ...edges].map((value) => ` - ${value}`).join('');
    properties.push([vertical ? 'width' : 'height', `calc(100%${less})`]);
  }
  const before = properties.map(
    ([property]) => [property, el.style.getPropertyValue(property), el.style.getPropertyPriority(property)] as const,
  );
  for (const [property, value] of properties) el.style.setProperty(property, value);
  return () => before.forEach(([property, value, priority]) => el.style.setProperty(property, value, priority));
}

const adopted = new WeakMap<ShadowRoot, Set<string>>();

/**
 * Vaul's and UI SDK's styles are added to the document, which a shadow root doesn't see. When a
 * drawer renders into one, the stylesheets that style drawers are copied into it, once per root.
 */
export function adoptDrawerStyles(root: ShadowRoot) {
  const doc = root.ownerDocument;
  if (!('adoptedStyleSheets' in root) || typeof CSSStyleSheet === 'undefined') return;
  const seen = adopted.get(root) ?? new Set<string>();
  adopted.set(root, seen);
  const sheets = [...Array.from(doc.styleSheets), ...(doc.adoptedStyleSheets ?? [])];
  const copies: CSSStyleSheet[] = [];
  for (const sheet of sheets) {
    let text: string;
    try {
      text = Array.from(sheet.cssRules, (rule) => rule.cssText).join('\n');
    } catch {
      continue; // A cross-origin stylesheet can't be read.
    }
    if (seen.has(text) || !/data-vaul|drawer-viewport|drawer-backdrop/.test(text)) continue;
    seen.add(text);
    const copy = new CSSStyleSheet();
    copy.replaceSync(text);
    copies.push(copy);
  }
  if (copies.length) root.adoptedStyleSheets = [...root.adoptedStyleSheets, ...copies];
}
