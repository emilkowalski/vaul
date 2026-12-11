export type DrawerDirection = 'top' | 'bottom' | 'left' | 'right';

/**
 * Where a drawer can rest, measured from the edge it comes from.
 * A fraction of the screen up to 1 (`0.5`), pixels (`320` or `"320px"`), `"20rem"`, `"50%"`, or `"content"`.
 */
export type SnapPoint = number | string;
