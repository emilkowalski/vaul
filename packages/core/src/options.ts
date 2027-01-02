import type { DialogProps, DrawerState, PartName, PartProps, SnapPoint } from './api';

/**
 * How a renderer has to declare or parse an option. An omitted option of any kind must reach
 * core as `undefined`, booleans included. `value` is anything else: pass it through untouched.
 */
export type OptionKind = 'boolean' | 'number' | 'string' | 'snapPoint' | 'snapPoints' | 'value' | 'callback';

type KindOf<T> = [T] extends [(...args: any[]) => unknown]
  ? 'callback'
  : [T] extends [boolean | 'trap-focus']
  ? 'boolean'
  : [T] extends [number]
  ? 'number'
  : [T] extends [string]
  ? 'string'
  : [T] extends [SnapPoint[]]
  ? 'snapPoints'
  : 'snapPoint' | 'value';
// Adding an option to the types without listing it below, or with the wrong kind, fails to compile.
type Kinds<T> = { [K in keyof T]-?: KindOf<NonNullable<T[K]>> };

/** Every root option. `modal` is a boolean that also takes `'trap-focus'`. */
export const rootOptions = {
  open: 'boolean',
  defaultOpen: 'boolean',
  dismissible: 'boolean',
  modal: 'boolean',
  snapToSequentialPoint: 'boolean',
  handleOnly: 'boolean',
  shouldScaleBackground: 'boolean',
  setBackgroundColorOnScale: 'boolean',
  autoFocus: 'boolean',
  closeOnOutsidePress: 'boolean',
  themeColor: 'boolean',
  preventEdgeSwipe: 'boolean',
  expandOnScroll: 'boolean',
  debug: 'boolean',
  nested: 'boolean',
  fixed: 'boolean',
  repositionInputs: 'boolean',
  noBodyStyles: 'boolean',
  disablePreventScroll: 'boolean',
  preventScrollRestoration: 'boolean',
  fadeFromIndex: 'number',
  closeThreshold: 'number',
  scrollLockTimeout: 'number',
  direction: 'string',
  driver: 'string',
  activeSnapPoint: 'snapPoint',
  modalAbove: 'snapPoint',
  snapPoints: 'snapPoints',
  container: 'value',
  physics: 'value',
  controller: 'value',
  persistentElements: 'value',
  onOpenChange: 'callback',
  onClose: 'callback',
  onAnimationEnd: 'callback',
  setActiveSnapPoint: 'callback',
  onDrag: 'callback',
  onRelease: 'callback',
  onSnapPointChange: 'callback',
  onDismissAttempt: 'callback',
} as const satisfies Kinds<DialogProps>;

/** Every option of every part, for telling them apart from DOM attributes. */
export const partOptions = {
  trigger: { disabled: 'boolean', focusableWhenDisabled: 'boolean', payload: 'value', shortcut: 'string' },
  portal: { container: 'value', forceMount: 'boolean' },
  overlay: { forceMount: 'boolean' },
  content: {
    initialFocus: 'value',
    finalFocus: 'value',
    keepMounted: 'boolean',
    forceMount: 'boolean',
    onOpenAutoFocus: 'callback',
    onCloseAutoFocus: 'callback',
    onEscapeKeyDown: 'callback',
    onPointerDownOutside: 'callback',
    onFocusOutside: 'callback',
    onInteractOutside: 'callback',
  },
  title: {},
  description: {},
  handle: { preventCycle: 'boolean' },
  close: { value: 'value', action: 'callback' },
} as const satisfies { [P in PartName]: Kinds<PartProps[P]> };

/**
 * Whether the overlay or content belongs in the tree. Both stay for the exit animation. Content
 * can also be kept while closed, by its own options or by its portal's.
 */
export function shouldMount(
  part: 'overlay' | 'content',
  state: DrawerState,
  content?: Pick<PartProps['content'], 'keepMounted' | 'forceMount'>,
  portal?: Pick<PartProps['portal'], 'forceMount'>,
): boolean {
  if (part === 'overlay') return state.present && state.modal !== false;
  return state.present || !!(content?.keepMounted || content?.forceMount || portal?.forceMount);
}
