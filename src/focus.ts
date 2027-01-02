import * as React from 'react';
import { createFocus, type FocusOptions } from './focus-core';
import { useIsomorphicLayoutEffect } from './utils';

export { revealFocus } from './focus-core';

type Options = FocusOptions & {
  content: React.RefObject<HTMLElement | null>;
  open: boolean;
};

export function useFocus(options: Options) {
  const latest = React.useRef(options);
  latest.current = options;
  const [focus] = React.useState(() => createFocus(options.content, () => latest.current));

  useIsomorphicLayoutEffect(() => {
    focus.setOpen(options.open);
  }, [options.open, focus]);

  useIsomorphicLayoutEffect(() => focus.destroy, [focus]);

  return { initialFocus: focus.initialFocus, finalFocus: focus.finalFocus };
}
