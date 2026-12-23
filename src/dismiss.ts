import * as React from 'react';
import { attachDismissCallbacks, type DismissHandlers } from './dismiss-core';

export { dismissalPrevented, type DismissHandlers } from './dismiss-core';

/** Runs the callbacks as their events happen, while this drawer is open and on top. */
export function useDismissCallbacks(
  content: HTMLElement | null,
  open: boolean,
  handlers: React.RefObject<DismissHandlers>,
) {
  React.useEffect(() => {
    if (!content || !open) return;
    return attachDismissCallbacks(content, handlers);
  }, [content, open, handlers]);
}
