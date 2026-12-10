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
