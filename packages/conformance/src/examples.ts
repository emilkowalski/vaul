import type { Demo } from './demo.js';

const places = [
  'Lisbon',
  'Porto',
  'Coimbra',
  'Sintra',
  'Faro',
  'Lagos',
  'Braga',
  'Évora',
  'Aveiro',
  'Cascais',
  'Setúbal',
  'Guimarães',
  'Viseu',
  'Nazaré',
  'Tomar',
  'Tavira',
  'Albufeira',
  'Óbidos',
  'Funchal',
  'Portimão',
  'Ponta Delgada',
  'Sagres',
  'Peniche',
  'Loulé',
];
const snapPoints = [0.28, 0.55, 0.92];
function example(heading: string, description: string, options: Demo['options'] = {}, extra: Partial<Demo> = {}): Demo {
  return { heading, description, trigger: 'Open drawer', options, ...extra };
}

export const examples: Record<string, Demo> = {
  basic: example('Default drawer', 'Drag the sheet down, tap outside, or press Escape to close.'),
  snaps: example(
    'Snap points',
    'Drag between three heights. Tap the handle or use its arrow keys to change height.',
    { snapPoints },
    { list: places },
  ),
  sequential: example(
    'One step at a time',
    'A fast swipe should move just one stop. Swipe down again from the lowest stop to close.',
    { snapPoints, snapToSequentialPoint: true },
  ),
  scroll: example(
    'Scrollable list',
    'Scroll through the places. Pull down at the top to dismiss the sheet.',
    {},
    { list: places },
  ),
  nested: example(
    'Nested drawers',
    'Open a second sheet. Dismiss it to return to this one.',
    { shouldScaleBackground: true },
    {
      nested: example(
        'Second drawer',
        'Swipe down or press Escape. The first drawer should stay open.',
        {},
        {
          trigger: 'Open second drawer',
          nested: example(
            'Third drawer',
            'Closing this one should bring the second drawer and the page forward one step.',
            {},
            { trigger: 'Open third drawer' },
          ),
        },
      ),
    },
  ),
  scaled: example('Scaled background', 'Drag slowly and watch the page scale and round behind the drawer.', {
    shouldScaleBackground: true,
  }),
  handle: example('Handle only', 'Drag the grip to dismiss. Dragging anywhere else should leave the sheet in place.', {
    handleOnly: true,
  }),
  selection: example(
    'Text selection',
    'Try selecting text in the shaded area. Start a swipe outside it to dismiss.',
    {},
    { noDrag: true },
  ),
  keyboard: example(
    'On-screen keyboard',
    'Scroll to the note field at the end of the list. Tap it to check that it stays above the keyboard.',
    {},
    { list: places, input: true },
  ),
  focus: example(
    'Autofocus',
    'Focus moves to the note field on open and back to the trigger on close.',
    { autoFocus: true },
    { input: true },
  ),
  retained: example(
    'Keep form state',
    'Type a note. Close and reopen the drawer to check that the note is still here.',
    {},
    { input: true, forceMount: true },
  ),
  nonmodal: example(
    'Non-modal',
    'The page behind the drawer remains interactive. Try switching frameworks while it is open.',
    { modal: false },
  ),
  locked: example(
    'Non-dismissible',
    'Swipes, outside taps and Escape should leave this open. Use the Close button to dismiss.',
    { dismissible: false },
  ),
  controlled: example(
    'Controlled state',
    'The page owns the open state and snap point. Tap the handle, then close and reopen.',
    { open: false, activeSnapPoint: snapPoints[0], snapPoints },
  ),
  refused: example(
    'Refuse a close',
    'The page ignores swipes, Escape and outside presses. Only the Close button is accepted.',
    { open: false },
  ),
  callbacks: example('Drag callbacks', 'Drag slowly, release, then check the event history below.', { driver: 'auto' }),
  left: example('From the left', 'Swipe toward the left edge to dismiss.', { direction: 'left' }),
  right: example('From the right', 'Swipe toward the right edge to dismiss.', { direction: 'right' }),
  top: example('From the top', 'Swipe up toward the top edge to dismiss.', { direction: 'top' }),
  heavy: example(
    '500 rows',
    'Scroll through a large list, then reopen it several times to test responsiveness.',
    { shouldScaleBackground: true },
    { list: Array.from({ length: 500 }, (_, i) => places[i % places.length]) },
  ),
};
