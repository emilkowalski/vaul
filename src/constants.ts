/** How far, in px, the page behind a drawer is inset when `shouldScaleBackground` is on. */
export const WINDOW_TOP_OFFSET = 26;

/** Corner radius, in px, of the page behind a drawer when `shouldScaleBackground` is on. */
export const BORDER_RADIUS = 8;

/** How far, in px, a drawer steps back when a drawer opened from inside it rises. */
export const NESTED_DISPLACEMENT = 16;

export const WRAPPER_SELECTOR = '[data-vaul-drawer-wrapper], [vaul-drawer-wrapper]';

/** How far UI SDK's scroll-snap driver lets a drawer scroll past its open position. */
export const OVERSCROLL_ROOM = 24;

/** How far past it a drawer that follows the finger scrolls instead. It hardly gives way any more by then. */
export const STRETCH_ROOM = 300;

/** How far UI SDK parks a bottom sheet behind the browser toolbar. */
export const TOOLBAR_BLEED = 120;

/** v1's motion, for what moves without UI SDK's springs. */
export const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';
export const SETTLE_DURATION = 500;

/** How a drawer gives way when it's pulled past its open position, whichever driver moves it. At
 * 100px and 300px this is within a pixel of v1's logarithmic pull. */
export const RUBBER_BAND = 0.55;
export const RUBBER_BAND_DIMENSION = 36;
