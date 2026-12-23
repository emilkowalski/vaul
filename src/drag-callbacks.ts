import * as React from 'react';
import { attachDragCallbacks, type DragCallbacks } from './drag-core';

export type { DragCallbacks };

export function useDragCallbacks(
  content: HTMLElement | null,
  drag: React.RefObject<DragCallbacks>,
  driver: string | undefined,
) {
  const enabled = !!drag.current.onDrag || !!drag.current.onRelease;
  React.useEffect(() => {
    if (content && enabled) return attachDragCallbacks(content, drag, driver);
  }, [content, drag, enabled, driver]);
}
