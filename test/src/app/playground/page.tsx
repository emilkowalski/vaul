'use client';

import * as AlertDialog from '@radix-ui/react-alert-dialog';
import * as Popover from '@radix-ui/react-popover';
import * as Select from '@radix-ui/react-select';
import clsx from 'clsx';
import * as React from 'react';
import { createDrawerController, Drawer, sheetPhysics, type DrawerDirection, type SnapPoint } from 'vaul';
import {
  Button,
  CloseRow,
  DeviceInfo,
  Field,
  Filler,
  inputClass,
  LogProvider,
  Open,
  Scenario,
  Section,
  Sheet,
  useLog,
  useLogged,
} from './parts';

const sections = [
  ['basics', 'Basics'],
  ['gestures', 'Gestures'],
  ['directions', 'Directions'],
  ['snap', 'Snap points'],
  ['nesting', 'Nesting'],
  ['forms', 'Forms & keyboard'],
  ['layers', 'Other libraries'],
  ['modality', 'Modality & focus'],
  ['layout', 'Layout'],
  ['control', 'Control & callbacks'],
  ['tuning', 'Feel'],
  ['stress', 'Stress'],
] as const;

export default function Playground() {
  const main = React.useRef<HTMLElement>(null);

  // Releasing inert otherwise restyles every demo before the first exit frame.
  // Reserve the actual section heights so jumping to a demo doesn't shift the page.
  React.useEffect(() => {
    if (!main.current || !CSS.supports('content-visibility', 'auto')) return;
    // The chat bubble in Layers is fixed to the screen and needs to escape its section.
    const sections = Array.from(main.current.querySelectorAll<HTMLElement>('section:not(#layers)'));
    const heights = sections.map((section) => section.getBoundingClientRect().height);
    sections.forEach((section, index) => {
      section.style.containIntrinsicBlockSize = `auto ${heights[index]}px`;
      section.style.contentVisibility = 'auto';
    });

    // WebKit still restyles offscreen cards when a modal releases inert.
    // Keep distant grids inert until the first exit frame has painted.
    const distant = new Set<Element>();
    const visibility = new IntersectionObserver((entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) distant.delete(target);
        else distant.add(target);
      }
    });
    let frame = 0;
    const held = new Set<HTMLElement>();
    const release = () => {
      held.forEach((grid) => {
        grid.inert = false;
      });
      held.clear();
    };
    const observer = new MutationObserver(() => {
      cancelAnimationFrame(frame);
      for (const section of sections) {
        const grid = section.lastElementChild;
        if (!(grid instanceof HTMLElement) || !distant.has(section)) continue;
        if (section.inert && !grid.inert) {
          grid.inert = true;
          held.add(grid);
        }
      }
      if (held.size && !sections.some((section) => section.inert)) {
        frame = requestAnimationFrame(() => {
          frame = requestAnimationFrame(release);
        });
      }
    });
    for (const section of sections) {
      visibility.observe(section);
      observer.observe(section, { attributeFilter: ['inert'] });
    }
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      visibility.disconnect();
      release();
    };
  }, []);

  return (
    <LogProvider>
      <ThemeColorMeta />
      <div data-vaul-drawer-wrapper="" className="min-h-screen bg-zinc-50 text-zinc-900">
        <header className="border-b border-zinc-200 bg-white">
          <div className="max-w-6xl mx-auto px-4 pt-4 pb-3 flex flex-col gap-2">
            <div className="flex items-baseline justify-between gap-4">
              <h1 className="font-semibold tracking-tight">Vaul 2 playground</h1>
              <span className="text-xs text-zinc-500">Tick “Works” as you go</span>
            </div>
            <DeviceInfo />
          </div>
        </header>
        <nav className="sticky top-0 z-40 border-b border-zinc-200 bg-white">
          <div className="max-w-6xl mx-auto flex gap-1.5 overflow-x-auto px-4 py-2 [scrollbar-width:none]">
            {sections.map(([id, label]) => (
              <a
                key={id}
                href={`#${id}`}
                className="shrink-0 rounded-full border border-zinc-200 bg-white px-3 h-7 inline-flex items-center text-xs !no-underline text-zinc-700 hover:bg-zinc-50"
              >
                {label}
              </a>
            ))}
          </div>
        </nav>

        <main ref={main} className="max-w-6xl mx-auto px-4 py-8 flex flex-col gap-12 !min-h-0">
          <Intro />
          <Basics />
          <Gestures />
          <Directions />
          <SnapPoints />
          <Nesting />
          <Forms />
          <Layers />
          <Modality />
          <Layout />
          <Control />
          <Tuning />
          <Stress />
          <p className="text-xs text-zinc-600 pb-24">
            The page is extra tall on purpose: scroll down before opening a drawer, and check the page is still there
            after it closes.
          </p>
        </main>
      </div>
    </LogProvider>
  );
}

function ThemeColorMeta() {
  React.useEffect(() => {
    if (document.querySelector('meta[name="theme-color"]')) return;
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    meta.content = '#fafafa';
    document.head.append(meta);
    return () => meta.remove();
  }, []);
  return null;
}

function Intro() {
  return (
    <div className="rounded-xl border border-zinc-200 bg-white p-4 text-sm text-zinc-600 space-y-2">
      <p>
        Every card is one scenario. Open it, do what the list says, and compare with how a native iOS sheet or Vaul 1
        feels. Things to watch everywhere: the drawer tracks your finger with no lag, it never jumps, the page behind
        never scrolls, and focus lands somewhere sensible.
      </p>
      <p>
        The <strong>Events</strong> button in the corner logs callbacks with their reasons. On a phone, open this page
        over your local network, and try it once in the browser and once added to the home screen.
      </p>
    </div>
  );
}

/* Basics -------------------------------------------------------------------------------- */

function Basics() {
  // Logging onRelease would opt this demo out of native scrolling on touch screens.
  const { onOpenChange, onClose, onAnimationEnd } = useLogged('basic');
  return (
    <Section id="basics" title="Basics" intro="The everyday drawer. Try every way of opening and closing it.">
      <Scenario
        n="1.1"
        title="Default drawer"
        tags={['Touch', 'Mouse', 'Keyboard']}
        checks={[
          'Opens with a smooth slide; the page dims behind it',
          'Closes by: swipe down, tapping the dim area, Escape, the Close button',
          'Focus returns to this button after closing (keyboard)',
          'Events log shows the right reason for each way of closing',
        ]}
      >
        <Sheet
          onOpenChange={onOpenChange}
          onClose={onClose}
          onAnimationEnd={onAnimationEnd}
          trigger={<Open />}
          title="Default drawer"
          description="Swipe down, tap outside or press Escape."
        >
          <Filler paragraphs={2} />
          <CloseRow />
        </Sheet>
      </Scenario>

      <Scenario
        n="1.2"
        title="Long scrollable content"
        tags={['Touch', 'Mouse']}
        checks={[
          'Content scrolls inside the drawer; the page behind does not',
          'Scrolled down, a swipe down scrolls the text first, not the drawer',
          'At the top of the text, keep pulling: the drawer follows and closes',
          'iOS: no rubber-banding of the whole page',
        ]}
      >
        <Sheet trigger={<Open />} title="Long content" className="h-[92%]">
          <Filler paragraphs={30} />
        </Sheet>
      </Scenario>

      <Scenario
        n="1.3"
        title="Short content"
        checks={['The drawer is only as tall as its content', 'The rounded top and handle look like Vaul 1']}
      >
        <Sheet trigger={<Open />} title="Just a line" description="Nothing else here." />
      </Scenario>

      <Scenario
        n="1.4"
        title="Default open"
        checks={['Toggle “mounted”: the drawer appears already open, without sliding in', 'Closing still animates']}
      >
        <DefaultOpen />
      </Scenario>

      <Scenario
        n="1.5"
        title="Drawer without an overlay"
        checks={['No dim layer, but the page is still inert while open', 'Tapping outside still closes it']}
      >
        <Sheet trigger={<Open />} title="No overlay" overlay={false} className="border-t border-zinc-200 shadow-2xl">
          <Filler paragraphs={2} />
        </Sheet>
      </Scenario>

      <Scenario
        n="1.6"
        title="Scrolled page"
        tags={['iOS', 'Android']}
        checks={[
          'Scroll the page far down first, then open',
          'The page does not jump to the top when opening or closing',
          'Safari toolbars don’t flicker',
        ]}
      >
        <Sheet trigger={<Open />} title="Scroll position" description="The page should stay exactly where it was.">
          <Filler paragraphs={3} />
        </Sheet>
      </Scenario>
    </Section>
  );
}

function DefaultOpen() {
  const [mounted, setMounted] = React.useState(false);
  return (
    <>
      <Button onClick={() => setMounted((value) => !value)}>{mounted ? 'Unmount' : 'Mount open'}</Button>
      {mounted ? (
        <Sheet defaultOpen trigger={<Open>Reopen</Open>} title="Open on mount" description="It skipped its entrance.">
          <CloseRow />
        </Sheet>
      ) : null}
    </>
  );
}

/* Gestures ------------------------------------------------------------------------------ */

function Gestures() {
  const log = useLog();
  const progress = React.useRef<HTMLDivElement>(null);
  return (
    <Section
      id="gestures"
      title="Gestures"
      intro="The feel. Compare with an iOS sheet (Maps, Notes share sheet) side by side if you can."
    >
      <Scenario
        n="2.1"
        title="Drag tracking and release"
        tags={['Touch', 'Mouse']}
        checks={[
          'The drawer stays exactly under your finger, from the first pixel',
          'Slow drag past halfway and let go: closes',
          'Slow drag less than halfway: springs back, no overshoot',
          'Quick short flick down: closes, keeping your speed',
          'The live % below follows your drag (onDrag)',
        ]}
      >
        <Sheet
          trigger={<Open />}
          title="Drag me"
          driver="auto"
          className="h-[70%]"
          onDrag={(_, percentage) => {
            const value = Math.round(percentage * 100) + '%';
            if (progress.current && progress.current.textContent !== value) progress.current.textContent = value;
          }}
          onRelease={(_, open) => {
            if (open && progress.current) progress.current.textContent = '0%';
            log('gestures', `onRelease(open=${open})`);
          }}
        >
          <div ref={progress} className="text-5xl font-semibold tabular-nums">
            0%
          </div>
          <p className="text-sm text-zinc-500 mt-2">dragged toward closed</p>
        </Sheet>
      </Scenario>

      <Scenario
        n="2.2"
        title="Rubber band"
        tags={['Touch', 'Mouse']}
        checks={[
          'Pull up past the top: it stretches a little, with resistance, then springs back',
          'Each extra inch moves the drawer less. Drag back to your starting point to undo the stretch.',
        ]}
      >
        <Sheet trigger={<Open />} title="Pull me up" className="h-[60%]" />
      </Scenario>

      <Scenario
        n="2.3"
        title="Interrupting"
        tags={['Touch', 'Mouse']}
        checks={[
          'Flick it closed and grab it again mid-way: it stops under your finger',
          'Tap the trigger again while it’s closing: it reopens from where it is',
          'Grab it while it’s still opening',
        ]}
      >
        <Sheet trigger={<Open />} title="Catch me" className="h-[70%]" />
      </Scenario>

      <Scenario
        n="2.4"
        title="Buttons, links and text inside"
        tags={['Touch', 'Mouse']}
        checks={[
          'Tapping a button is a tap, not a drag',
          'Starting a drag on a button still drags the drawer',
          'Long-press selects text on mobile; double-click selects a word on desktop',
        ]}
      >
        <Sheet trigger={<Open />} title="Taps vs drags" className="h-[60%]">
          <ButtonGrid />
          <p className="text-sm text-zinc-600 mt-4 select-text">
            Select this sentence. <a href="#gestures">A link</a> should be tappable too.
          </p>
        </Sheet>
      </Scenario>

      <Scenario
        n="2.5"
        title="Horizontal scrolling inside"
        tags={['Touch']}
        checks={[
          'Swipe the cards sideways: they scroll, the drawer doesn’t move',
          'A diagonal swipe that starts mostly vertical drags the drawer',
          'The range slider moves without dragging the drawer',
        ]}
      >
        <Sheet trigger={<Open />} title="Carousel" className="h-[60%]">
          <div
            role="region"
            aria-label="Cards"
            tabIndex={0}
            className="flex gap-3 overflow-x-auto snap-x snap-mandatory -mx-5 px-5 pb-2"
          >
            {Array.from({ length: 10 }, (_, index) => (
              <div
                key={index}
                className="snap-start shrink-0 w-40 h-28 rounded-xl bg-zinc-100 grid place-items-center text-zinc-500"
              >
                Card {index + 1}
              </div>
            ))}
          </div>
          <Field label="Range">
            <input type="range" className="w-full mt-2" />
          </Field>
        </Sheet>
      </Scenario>

      <Scenario
        n="2.6"
        title="data-vaul-no-drag"
        tags={['Touch', 'Mouse']}
        checks={[
          'Dragging the grey “signature” area doesn’t move the drawer',
          'Dragging anywhere else does',
          'Toggle it off: the area drags the drawer again',
        ]}
      >
        <NoDrag />
      </Scenario>

      <Scenario
        n="2.7"
        title="handleOnly"
        tags={['Touch', 'Mouse']}
        checks={[
          'Only the handle drags the drawer',
          'The body scrolls freely and selects text',
          'Tap the handle: nothing breaks (no snap points to cycle)',
        ]}
      >
        <Sheet trigger={<Open />} title="Handle only" handleOnly className="h-[70%]">
          <Filler paragraphs={12} />
        </Sheet>
      </Scenario>

      <Scenario
        n="2.8"
        title="Edge swipes"
        tags={['iOS']}
        checks={[
          'Drawer open: swiping from the left screen edge shouldn’t navigate back',
          'With preventEdgeSwipe, presses at the edges never start Safari’s gesture',
        ]}
      >
        <Sheet trigger={<Open />} title="Edge swipes" preventEdgeSwipe className="h-[60%]">
          <p className="text-sm text-zinc-600">Swipe in from the left or right edge.</p>
        </Sheet>
      </Scenario>
    </Section>
  );
}

function ButtonGrid() {
  const [count, setCount] = React.useState(0);
  return (
    <div className="grid grid-cols-3 gap-2">
      {Array.from({ length: 6 }, (_, index) => (
        <Button key={index} onClick={() => setCount((value) => value + 1)}>
          Tap {index + 1}
        </Button>
      ))}
      <div className="col-span-3 text-sm text-zinc-500">Taps: {count}</div>
    </div>
  );
}

function NoDrag() {
  const [blocked, setBlocked] = React.useState(true);
  return (
    <Sheet trigger={<Open />} title="No-drag area" className="h-[60%]">
      <div
        data-vaul-no-drag={blocked ? '' : undefined}
        className={clsx(
          'h-40 rounded-xl grid place-items-center text-sm',
          blocked ? 'bg-zinc-200 text-zinc-600' : 'bg-zinc-50 text-zinc-600',
        )}
      >
        {blocked ? 'Signature area (no drag)' : 'Draggable now'}
      </div>
      <Button className="mt-3" onClick={() => setBlocked((value) => !value)}>
        {blocked ? 'Allow dragging here' : 'Block dragging here'}
      </Button>
    </Sheet>
  );
}

/* Directions ---------------------------------------------------------------------------- */

function Directions() {
  const directions: DrawerDirection[] = ['bottom', 'top', 'left', 'right'];
  return (
    <Section id="directions" title="Directions" intro="Each edge drags toward itself to close.">
      {directions.map((direction, index) => (
        <Scenario
          key={direction}
          n={`3.${index + 1}`}
          title={`From the ${direction}`}
          tags={['Touch', 'Mouse']}
          checks={[
            `Slides in from the ${direction} and rests flush against it`,
            `Swipe toward the ${direction} to close; away from it rubber-bands`,
            'Rotating the phone keeps it flush',
          ]}
        >
          <Sheet
            trigger={<Open />}
            direction={direction}
            title={`${direction[0]!.toUpperCase()}${direction.slice(1)} drawer`}
          >
            <Filler paragraphs={direction === 'left' || direction === 'right' ? 8 : 2} />
            <CloseRow />
          </Sheet>
        </Scenario>
      ))}
      <Scenario
        n="3.5"
        title="Side drawer as navigation"
        tags={['Touch', 'Mouse', 'Keyboard']}
        checks={['A menu of links; Tab moves through them', 'Choosing one closes the drawer']}
      >
        <Sheet trigger={<Open>Menu</Open>} direction="left" title="Navigation">
          <nav className="flex flex-col">
            {['Home', 'Inbox', 'Projects', 'Settings', 'Help'].map((item) => (
              <Drawer.Close key={item} asChild>
                <a href="#directions" className="py-3 border-b border-zinc-100 !no-underline text-zinc-800">
                  {item}
                </a>
              </Drawer.Close>
            ))}
          </nav>
        </Sheet>
      </Scenario>
    </Section>
  );
}

/* Snap points --------------------------------------------------------------------------- */

const mapSnaps: SnapPoint[] = ['148px', '355px', 1];

function SnapPoints() {
  return (
    <Section id="snap" title="Snap points" intro="Resting heights, like Apple Maps.">
      <Scenario
        n="4.1"
        title="Three snap points"
        tags={['Touch', 'Mouse']}
        checks={[
          'Opens at 148px, with the page undimmed and still usable',
          'Drag up slowly: settles on 355px, then full height',
          'A hard flick up from the bottom one skips straight to full',
          'From full height, flick down fast to close in one gesture. Drag more slowly to land at a lower stop.',
          'Only the full height dims the page',
          'Drag down from 148px closes',
        ]}
      >
        <SnapDemo snapPoints={mapSnaps} />
      </Scenario>

      <Scenario
        n="4.2"
        title="Sequential snapping"
        tags={['Touch', 'Mouse']}
        checks={['Even a hard flick moves one snap point at a time']}
      >
        <SnapDemo snapPoints={mapSnaps} snapToSequentialPoint />
      </Scenario>

      <Scenario
        n="4.3"
        title="Dim from the first point"
        checks={['fadeFromIndex={0}: the page dims at every snap point']}
      >
        <SnapDemo snapPoints={mapSnaps} fadeFromIndex={0} />
      </Scenario>

      <Scenario
        n="4.4"
        title="Fractions"
        checks={['Snap points 0.25, 0.5 and 1 of the screen', 'Rotate the phone: the points follow the new height']}
      >
        <SnapDemo snapPoints={[0.25, 0.5, 1]} />
      </Scenario>

      <Scenario
        n="4.5"
        title="Handle with snap points"
        tags={['Touch', 'Mouse', 'Keyboard', 'Screen reader']}
        checks={[
          'Tap the handle: moves to the next point, wrapping around',
          'Tab to the handle: it’s announced as “Resize drawer”',
          'Arrow up/down step between points; Home/End jump',
        ]}
      >
        <SnapDemo snapPoints={['148px', '355px', 1]} showHandle />
      </Scenario>

      <Scenario
        n="4.6"
        title="Scrolling list with snap points"
        tags={['Touch']}
        checks={[
          'At 355px, drag the list up: the drawer expands to full first, then the list scrolls',
          'At full height, the list scrolls; at its top, pulling down shrinks the drawer',
        ]}
      >
        <SnapDemo snapPoints={['355px', 1]} long />
      </Scenario>

      <Scenario
        n="4.7"
        title="Controlled snap point"
        checks={[
          'The buttons below move the open drawer',
          'Dragging updates the readout',
          'Closing resets it to the first point',
        ]}
      >
        <ControlledSnap />
      </Scenario>
      <Scenario
        n="4.8"
        title="Scroll at every snap point"
        tags={['Touch', 'Mouse', 'Keyboard']}
        checks={[
          'Scroll to the last row while the drawer stays at its current height',
          'Tap the handle to resize. The Done button stays below the list at each stop.',
        ]}
      >
        <ScrollableSnap />
      </Scenario>
    </Section>
  );
}

function SnapDemo({
  snapPoints,
  showHandle = true,
  long = false,
  ...props
}: {
  snapPoints: SnapPoint[];
  showHandle?: boolean;
  long?: boolean;
  snapToSequentialPoint?: boolean;
  fadeFromIndex?: number;
}) {
  const [snap, setSnap] = React.useState<SnapPoint | null>(snapPoints[0]!);
  const logged = useLogged('snap');
  return (
    <Sheet
      {...logged}
      {...props}
      // Keep native scrolling with the release logger. Sequential snapping needs the pointer driver.
      driver={props.snapToSequentialPoint ? 'pointer' : 'auto'}
      trigger={<Open>Open ({snapPoints.map(String).join(', ')})</Open>}
      title="Snap points"
      description={`At ${JSON.stringify(snap)}`}
      snapPoints={snapPoints}
      activeSnapPoint={snap}
      setActiveSnapPoint={(value) => {
        logged.setActiveSnapPoint?.(value);
        setSnap(value);
      }}
      handle={showHandle}
      className="h-full max-h-[97%]"
    >
      <Filler paragraphs={long ? 30 : 4} />
    </Sheet>
  );
}

function ScrollableSnap() {
  const [snap, setSnap] = React.useState<SnapPoint | null>('240px');
  return (
    <Drawer.Root
      snapPoints={['240px', '400px', 1]}
      activeSnapPoint={snap}
      setActiveSnapPoint={setSnap}
      expandOnScroll={false}
    >
      <Open />
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 bg-black/40" />
        <Drawer.Content className="fixed inset-x-0 bottom-0 h-full max-h-[95%] rounded-t-xl bg-white">
          <div className="flex flex-col max-h-full" style={{ height: typeof snap === 'string' ? snap : '100%' }}>
            <Drawer.Handle className="my-3 shrink-0" />
            <Drawer.Title className="px-5 pb-3 font-semibold">Saved places</Drawer.Title>
            <ol className="min-h-0 flex-1 overflow-y-auto px-5" aria-label="Places" tabIndex={0}>
              {Array.from({ length: 50 }, (_, i) => (
                <li className="border-t py-3" key={i}>
                  Place {i + 1}
                </li>
              ))}
            </ol>
            <div className="shrink-0 border-t p-3">
              <Drawer.Close className="w-full rounded-lg bg-zinc-900 py-2 text-white">Done</Drawer.Close>
            </div>
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}

function ControlledSnap() {
  const snapPoints: SnapPoint[] = ['148px', '355px', 1];
  const [snap, setSnap] = React.useState<SnapPoint | null>(snapPoints[0]!);
  return (
    <>
      <span className="text-sm text-zinc-500 self-center">Now: {JSON.stringify(snap)}</span>
      <Sheet
        trigger={<Open />}
        title="Controlled snap point"
        snapPoints={snapPoints}
        activeSnapPoint={snap}
        setActiveSnapPoint={setSnap}
        modal={false}
        className="h-full max-h-[97%]"
      >
        <div className="flex gap-2 flex-wrap">
          {snapPoints.map((point) => (
            <Button key={String(point)} onClick={() => setSnap(point)}>
              Go to {String(point)}
            </Button>
          ))}
        </div>
      </Sheet>
    </>
  );
}

/* Nesting ------------------------------------------------------------------------------- */

function Nesting() {
  return (
    <Section id="nesting" title="Nesting" intro="A drawer opened from inside another steps the parent back, like iOS.">
      <Scenario
        n="5.1"
        title="Two levels"
        tags={['Touch', 'Mouse', 'Keyboard']}
        checks={[
          'The child is almost as tall as the parent, which steps back so its top peeks out above the child',
          'Escape closes only the child',
          'Swiping the child closes only the child',
        ]}
      >
        <Sheet trigger={<Open />} title="Parent" className="h-[96%]">
          <Filler paragraphs={2} />
          <Sheet nested trigger={<Open>Open child</Open>} title="Child" className="h-[94%]">
            <Filler paragraphs={2} />
            <CloseRow label="Close child" />
          </Sheet>
        </Sheet>
      </Scenario>

      <Scenario
        n="5.2"
        title="Three levels"
        checks={['Each level steps the one below back', 'Closing walks back down one at a time']}
      >
        <Sheet trigger={<Open />} title="Level 1" className="h-[96%]">
          <Sheet nested trigger={<Open>Level 2</Open>} title="Level 2" className="h-[94%]">
            <Sheet nested trigger={<Open>Level 3</Open>} title="Level 3" className="h-[92%]">
              <CloseRow />
            </Sheet>
          </Sheet>
        </Sheet>
      </Scenario>

      <Scenario
        n="5.3"
        title="Nested side drawers"
        checks={['A right drawer opening another right drawer', 'The parent steps back sideways']}
      >
        <Sheet trigger={<Open />} direction="right" title="Settings">
          <Sheet nested direction="right" trigger={<Open>Advanced</Open>} title="Advanced">
            <CloseRow />
          </Sheet>
        </Sheet>
      </Scenario>

      <Scenario
        n="5.4"
        title="Scaled background + nested"
        tags={['iOS']}
        checks={[
          'The page and all open drawers step back together at each level',
          'Closing each drawer restores the previous scale',
        ]}
      >
        <Sheet trigger={<Open />} title="Parent" shouldScaleBackground className="h-[96%]">
          <Sheet nested trigger={<Open>Open child</Open>} title="Child" className="h-[94%]">
            <Sheet nested trigger={<Open>Open grandchild</Open>} title="Grandchild" className="h-[92%]">
              <CloseRow />
            </Sheet>
            <CloseRow />
          </Sheet>
        </Sheet>
      </Scenario>

      <Scenario
        n="5.5"
        title="Replace one drawer with another"
        checks={['“Next” closes this drawer and opens the second one', 'No flicker, no stuck overlay']}
      >
        <SwapDrawers />
      </Scenario>
    </Section>
  );
}

function SwapDrawers() {
  const [first, setFirst] = React.useState(false);
  const [second, setSecond] = React.useState(false);
  return (
    <>
      <Button onClick={() => setFirst(true)}>Open first</Button>
      <Sheet open={first} onOpenChange={setFirst} trigger={null} title="First">
        <Button
          onClick={() => {
            setFirst(false);
            setSecond(true);
          }}
        >
          Next
        </Button>
      </Sheet>
      <Sheet open={second} onOpenChange={setSecond} trigger={null} title="Second">
        <CloseRow />
      </Sheet>
    </>
  );
}

/* Forms --------------------------------------------------------------------------------- */

function Forms() {
  return (
    <Section
      id="forms"
      title="Forms & keyboard"
      intro="Where mobile drawers usually break. Test on a real phone with the on-screen keyboard."
    >
      <Scenario
        n="6.1"
        title="Input at the bottom"
        tags={['iOS', 'Android']}
        checks={[
          'Tap the input: the keyboard opens and the drawer moves up with it, so the input stays visible',
          'The drawer doesn’t jump or leave a gap when the keyboard closes',
          'Dragging the drawer while the keyboard is up works',
        ]}
      >
        <Sheet trigger={<Open />} title="Leave a comment">
          <Filler paragraphs={1} />
          <input aria-label="Comment" className={clsx(inputClass, 'w-full mt-4')} placeholder="Write something…" />
        </Sheet>
      </Scenario>

      <Scenario
        n="6.2"
        title="A full form"
        tags={['iOS', 'Android', 'Keyboard']}
        checks={[
          'Every field can be focused; the focused one scrolls into view above the keyboard',
          'Dragging from an input doesn’t move the drawer; selecting text in it works',
          'Tab and Shift+Tab stay inside the drawer',
          'Native select and date pickers open normally',
        ]}
      >
        <Sheet trigger={<Open />} title="Create account" className="h-[90%]">
          <form className="flex flex-col gap-3" onSubmit={(event) => event.preventDefault()}>
            <Field label="Name">
              <input className={inputClass} autoComplete="name" />
            </Field>
            <Field label="Email">
              <input className={inputClass} type="email" autoComplete="email" />
            </Field>
            <Field label="Password">
              <input className={inputClass} type="password" autoComplete="new-password" />
            </Field>
            <Field label="Birthday">
              <input className={inputClass} type="date" />
            </Field>
            <Field label="Amount">
              <input className={inputClass} type="number" inputMode="decimal" />
            </Field>
            <Field label="Country (native select)">
              <select className={inputClass}>
                <option>Poland</option>
                <option>Germany</option>
                <option>United States</option>
              </select>
            </Field>
            <Field label="Bio">
              <textarea className={clsx(inputClass, 'h-28 py-2')} />
            </Field>
            <div contentEditable suppressContentEditableWarning className={clsx(inputClass, 'h-auto py-2')}>
              Editable text
            </div>
            <Button type="submit">Submit</Button>
          </form>
        </Sheet>
      </Scenario>

      <Scenario
        n="6.3"
        title="Autofocus"
        tags={['iOS', 'Android']}
        checks={[
          'autoFocus: the first field is focused and the keyboard opens right away',
          'Without it (others here), opening by touch doesn’t pop the keyboard',
        ]}
      >
        <Sheet trigger={<Open />} title="Search" autoFocus>
          <input aria-label="Search" className={clsx(inputClass, 'w-full')} placeholder="Search…" type="search" />
        </Sheet>
      </Scenario>

      <Scenario
        n="6.4"
        title="Drawer inside a form"
        tags={['Keyboard']}
        checks={['Pressing Enter in the drawer’s field does not submit the outer form (counter stays)']}
      >
        <FormWrapped />
      </Scenario>

      <Scenario
        n="6.5"
        title="Keep state while closed"
        checks={['Type a draft, close, reopen: the text is still there (forceMount)']}
      >
        <Drawer.Root>
          <Open />
          <Drawer.Portal forceMount>
            <Drawer.Overlay className="fixed inset-0 bg-black/40" />
            <Drawer.Content className="fixed bottom-0 inset-x-0 bg-white rounded-t-[10px] p-5 outline-none">
              <Drawer.Handle className="mb-4" />
              <Drawer.Title className="font-semibold mb-3">Draft</Drawer.Title>
              <textarea
                aria-label="Draft"
                className={clsx(inputClass, 'w-full h-28 py-2')}
                placeholder="Type, close, reopen"
              />
            </Drawer.Content>
          </Drawer.Portal>
        </Drawer.Root>
      </Scenario>
    </Section>
  );
}

function FormWrapped() {
  const [submits, setSubmits] = React.useState(0);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        setSubmits((value) => value + 1);
      }}
      className="flex gap-2 items-center"
    >
      <Sheet trigger={<Open />} title="Inside a form">
        <input aria-label="Message" className={clsx(inputClass, 'w-full')} placeholder="Press Enter here" />
      </Sheet>
      <span className="text-sm text-zinc-500">Outer submits: {submits}</span>
    </form>
  );
}

/* Other libraries ----------------------------------------------------------------------- */

function Layers() {
  return (
    <Section
      id="layers"
      title="Other libraries"
      intro="Popups from libraries that render into <body> (Radix, shadcn, Headless UI…) must show above the drawer and work."
    >
      <Scenario
        n="7.1"
        title="Radix Select"
        tags={['Touch', 'Mouse', 'Keyboard']}
        checks={[
          'The list shows above the drawer',
          'Picking an option works and the drawer stays open',
          'Escape closes the list first',
        ]}
      >
        <Sheet trigger={<Open />} title="Pick a fruit">
          <FruitSelect />
        </Sheet>
      </Scenario>

      <Scenario
        n="7.2"
        title="Radix Popover"
        checks={['Opens above the drawer; its button is clickable', 'Clicking inside it doesn’t close the drawer']}
      >
        <Sheet trigger={<Open />} title="Popover">
          <ClickPopover />
        </Sheet>
      </Scenario>

      <Scenario
        n="7.3"
        title="Confirm before closing"
        tags={['Touch', 'Keyboard']}
        checks={[
          'Not dismissible: swiping down resists and springs back, then a Radix AlertDialog asks to discard',
          'Escape closes the alert first, then asks again',
          '“Discard” closes the drawer',
        ]}
      >
        <DiscardChanges />
      </Scenario>

      <Scenario
        n="7.4"
        title="Floating chat button"
        tags={['Touch', 'Mouse']}
        checks={[
          'The black “Chat” bubble (data-vaul-elevate) stays tappable above the drawer',
          'Tapping it doesn’t close the drawer',
        ]}
      >
        <ChatBubbleDemo />
      </Scenario>
    </Section>
  );
}

function FruitSelect() {
  const [value, setValue] = React.useState('apple');
  return (
    <Select.Root value={value} onValueChange={setValue}>
      <Select.Trigger aria-label="Fruit" className={clsx(inputClass, 'inline-flex items-center justify-between w-48')}>
        <Select.Value />
        <Select.Icon>▾</Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content
          position="popper"
          sideOffset={4}
          className="bg-white border border-zinc-200 rounded-lg shadow-lg p-1 w-48"
        >
          <Select.Viewport>
            {['apple', 'banana', 'cherry', 'grape', 'mango'].map((fruit) => (
              <Select.Item
                key={fruit}
                value={fruit}
                className="px-3 py-2 rounded-md text-sm outline-none data-[highlighted]:bg-zinc-100 capitalize"
              >
                <Select.ItemText>{fruit}</Select.ItemText>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  );
}

function ClickPopover() {
  const [clicks, setClicks] = React.useState(0);
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button>Open popover</Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          aria-label="Click counter"
          sideOffset={6}
          className="bg-white border border-zinc-200 rounded-lg shadow-lg p-3"
        >
          <Button onClick={() => setClicks((value) => value + 1)}>Clicked {clicks}</Button>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function DiscardChanges() {
  const [open, setOpen] = React.useState(false);
  const [asking, setAsking] = React.useState(false);
  return (
    <>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        dismissible={false}
        onDismissAttempt={() => setAsking(true)}
        contentProps={{ onEscapeKeyDown: () => setAsking(true) }}
        trigger={<Open />}
        title="Edit profile"
        description="Try to swipe this away."
      >
        <input aria-label="Display name" className={clsx(inputClass, 'w-full')} defaultValue="Unsaved change" />
        <AlertDialog.Root open={asking} onOpenChange={setAsking}>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className="fixed inset-0 bg-black/50" />
            <AlertDialog.Content className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 bg-white rounded-xl p-5 w-[min(90vw,320px)] shadow-xl">
              <AlertDialog.Title className="font-semibold">Discard changes?</AlertDialog.Title>
              <AlertDialog.Description className="text-sm text-zinc-500 mt-1">
                Your edits will be lost.
              </AlertDialog.Description>
              <div className="flex justify-end gap-2 mt-4">
                <AlertDialog.Cancel asChild>
                  <Button>Keep editing</Button>
                </AlertDialog.Cancel>
                <AlertDialog.Action asChild>
                  <Button className="!bg-zinc-900 !text-white" onClick={() => setOpen(false)}>
                    Discard
                  </Button>
                </AlertDialog.Action>
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>
      </Sheet>
    </>
  );
}

function ChatBubbleDemo() {
  const [messages, setMessages] = React.useState(0);
  const [open, setOpen] = React.useState(false);
  const [pinned, setPinned] = React.useState(false);
  return (
    <>
      <Sheet trigger={<Open />} title="Order details" open={open} onOpenChange={setOpen}>
        <Filler paragraphs={2} />
      </Sheet>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={pinned} onChange={(event) => setPinned(event.target.checked)} />
        Show chat on all drawers
      </label>
      {(open || pinned) && (
        <button
          id="chat-bubble"
          data-vaul-elevate=""
          onClick={() => setMessages((value) => value + 1)}
          className="fixed bottom-3 left-3 z-50 rounded-full bg-zinc-900 text-white text-xs font-medium h-11 px-4 shadow-lg"
        >
          Chat ({messages})
        </button>
      )}
    </>
  );
}

/* Modality & focus ---------------------------------------------------------------------- */

function Modality() {
  const [behind, setBehind] = React.useState(0);
  return (
    <Section id="modality" title="Modality & focus" intro="What the rest of the page can do while a drawer is open.">
      <Scenario
        n="8.1"
        title="Non-modal"
        tags={['Touch', 'Mouse']}
        checks={[
          'No overlay; the page scrolls and this counter button works while open',
          'Tapping outside doesn’t close it',
        ]}
      >
        <Button onClick={() => setBehind((value) => value + 1)}>Behind: {behind}</Button>
        <Sheet trigger={<Open />} title="Non-modal" modal={false} className="shadow-[0_-8px_30px_rgba(0,0,0,0.12)]">
          <CloseRow />
        </Sheet>
      </Scenario>

      <Scenario
        n="8.2"
        title="Trap focus only"
        tags={['Keyboard']}
        checks={['modal="trap-focus": the page stays visible and scrollable, but Tab stays inside']}
      >
        <Sheet trigger={<Open />} title="Trap focus" modal="trap-focus" overlay={false} className="shadow-2xl">
          <div className="flex gap-2">
            <Button>One</Button>
            <Button>Two</Button>
            <Button>Three</Button>
          </div>
        </Sheet>
      </Scenario>

      <Scenario
        n="8.3"
        title="Not dismissible"
        tags={['Touch', 'Keyboard']}
        checks={['Swipe, outside tap and Escape all resist', 'Only the button closes it']}
      >
        <NonDismissible />
      </Scenario>

      <Scenario
        n="8.4"
        title="Focus behavior"
        tags={['Keyboard', 'Screen reader']}
        checks={[
          'Keyboard open: focus moves into the drawer; Tab cycles inside',
          'VoiceOver/TalkBack announce a dialog with its title and description',
          'Closing returns focus to the trigger',
        ]}
      >
        <Sheet trigger={<Open />} title="Focus" description="Use Tab and Shift+Tab.">
          <div className="flex gap-2 flex-wrap">
            <Button>First</Button>
            <Button>Second</Button>
            <a href="#modality">A link</a>
          </div>
          <CloseRow />
        </Sheet>
      </Scenario>

      <Scenario
        n="8.5"
        title="Keep focus where it lands"
        tags={['Keyboard']}
        checks={['onCloseAutoFocus with preventDefault: closing does not move focus back to the trigger']}
      >
        <Sheet
          trigger={<Open />}
          title="No focus return"
          contentProps={{ onCloseAutoFocus: (event) => event.preventDefault() }}
        >
          <CloseRow />
        </Sheet>
      </Scenario>

      <Scenario
        n="8.6"
        title="Async close"
        checks={['“Save” shows a pending state for 1.5s, then closes', 'The drawer can’t be dismissed meanwhile']}
      >
        <Sheet trigger={<Open />} title="Save changes">
          <Drawer.Close
            action={() => new Promise((resolve) => setTimeout(resolve, 1500))}
            className="inline-flex items-center justify-center rounded-lg bg-zinc-900 text-white h-9 px-4 text-sm font-medium data-[pending]:opacity-50"
          >
            Save
          </Drawer.Close>
        </Sheet>
      </Scenario>
    </Section>
  );
}

function NonDismissible() {
  const [open, setOpen] = React.useState(false);
  const log = useLog();
  return (
    <>
      <Button onClick={() => setOpen(true)}>Open</Button>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        dismissible={false}
        onDismissAttempt={(details) => log('locked', `onDismissAttempt reason=${details.reason}`)}
        trigger={null}
        title="Accept the terms"
      >
        <Filler paragraphs={2} />
        <Button className="mt-4" onClick={() => setOpen(false)}>
          I agree
        </Button>
      </Sheet>
    </>
  );
}

/* Layout -------------------------------------------------------------------------------- */

function Layout() {
  return (
    <Section id="layout" title="Layout" intro="How the drawer sits with the page around it.">
      <Scenario
        n="9.1"
        title="Scaled background"
        tags={['iOS']}
        checks={[
          'The page shrinks, rounds its corners and moves down a little, on black',
          'It follows your drag, frame by frame',
          'Afterwards the page has no leftover transform (sticky header still sticks)',
        ]}
      >
        <Sheet trigger={<Open />} title="Scaled background" shouldScaleBackground className="h-[80%]">
          <Filler paragraphs={3} />
        </Sheet>
      </Scenario>

      <Scenario
        n="9.2"
        title="Scaled, without black"
        checks={['setBackgroundColorOnScale={false}: the area behind the page keeps its color']}
      >
        <Sheet
          trigger={<Open />}
          title="No black"
          shouldScaleBackground
          setBackgroundColorOnScale={false}
          className="h-[80%]"
        />
      </Scenario>

      <Scenario
        n="9.3"
        title="Inside a container"
        checks={[
          'The drawer and its overlay stay inside the phone frame',
          'Rounded corners clip the drawer',
          'Scroll the page: the frame and drawer move together',
        ]}
      >
        <PhoneFrame />
      </Scenario>

      <Scenario
        n="9.4"
        title="Safari toolbar color"
        tags={['iOS']}
        checks={['themeColor: the status bar / toolbar darkens with the overlay, and back after closing']}
      >
        <Sheet trigger={<Open />} title="Theme color" themeColor />
      </Scenario>

      <Scenario
        n="9.5"
        title="Growing content"
        checks={[
          'Add rows: the drawer grows smoothly up to the top, then scrolls',
          'Remove rows: it shrinks without jumping',
        ]}
      >
        <GrowingList />
      </Scenario>

      <Scenario
        n="9.6"
        title="Sticky header and footer"
        tags={['Touch']}
        checks={[
          'Header and footer stay put while the middle scrolls',
          'Dragging from the header or footer drags the drawer',
        ]}
      >
        <Sheet trigger={<Open />} title="Cart" className="h-[85%]">
          <div className="flex flex-col h-full -mb-6">
            <div className="flex-1 space-y-2">
              {Array.from({ length: 25 }, (_, index) => (
                <div
                  key={index}
                  className="h-14 rounded-lg bg-zinc-50 border border-zinc-100 flex items-center px-3 text-sm"
                >
                  Item {index + 1}
                </div>
              ))}
            </div>
            <div className="sticky bottom-0 bg-white border-t border-zinc-100 py-3 -mx-5 px-5 mt-3">
              <Button className="w-full !bg-zinc-900 !text-white">Checkout</Button>
            </div>
          </div>
        </Sheet>
      </Scenario>

      <Scenario
        n="9.7"
        title="Dark drawer"
        checks={['A dark sheet with a light handle; overscroll below it stays dark']}
      >
        <Sheet
          trigger={<Open />}
          title="Dark"
          className="!bg-zinc-900 [&_*]:!text-zinc-100 [&_[data-vaul-handle]]:!bg-zinc-600"
        >
          <Filler paragraphs={2} />
        </Sheet>
      </Scenario>
    </Section>
  );
}

function PhoneFrame() {
  const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
  return (
    <div
      ref={setFrame}
      className="relative w-full h-[420px] rounded-[28px] border-[6px] border-zinc-900 bg-zinc-100 overflow-hidden grid place-items-center"
    >
      <Drawer.Root container={frame}>
        <Open>Open in frame</Open>
        <Drawer.Portal>
          <Drawer.Overlay className="absolute inset-0 bg-black/40" />
          <Drawer.Content className="absolute bottom-0 inset-x-0 h-[60%] bg-white rounded-t-[10px] p-5 outline-none">
            <Drawer.Handle className="mb-4" />
            <Drawer.Title className="font-semibold">In a frame</Drawer.Title>
            <p className="text-sm text-zinc-500 mt-1">Swipe me down.</p>
          </Drawer.Content>
        </Drawer.Portal>
      </Drawer.Root>
    </div>
  );
}

function GrowingList() {
  const [rows, setRows] = React.useState(2);
  return (
    <Sheet trigger={<Open />} title={`${rows} rows`}>
      <div className="flex gap-2 mb-3">
        <Button onClick={() => setRows((value) => value + 3)}>Add 3</Button>
        <Button onClick={() => setRows((value) => Math.max(0, value - 3))}>Remove 3</Button>
      </div>
      <div className="space-y-2">
        {Array.from({ length: rows }, (_, index) => (
          <div key={index} className="h-12 rounded-lg bg-zinc-50 border border-zinc-100 flex items-center px-3 text-sm">
            Row {index + 1}
          </div>
        ))}
      </div>
    </Sheet>
  );
}

/* Control & callbacks ------------------------------------------------------------------- */

const controller = createDrawerController();

function Control() {
  const [open, setOpen] = React.useState(false);
  const logged = useLogged('controlled');
  return (
    <Section id="control" title="Control & callbacks" intro="Open the Events panel while trying these.">
      <Scenario
        n="10.1"
        title="Controlled"
        checks={[
          'The outside buttons open and close it',
          'Swipe and Escape update the “open” readout',
          'Events show onOpenChange → onClose → onAnimationEnd',
        ]}
      >
        <Button onClick={() => setOpen(true)}>Open</Button>
        <Button onClick={() => setOpen(false)}>Close</Button>
        <span className="text-sm text-zinc-500 self-center">open: {String(open)}</span>
        <Sheet
          {...logged}
          open={open}
          onOpenChange={(next, details) => {
            logged.onOpenChange?.(next, details);
            setOpen(next);
          }}
          trigger={null}
          title="Controlled"
        >
          <Button onClick={() => setOpen(false)}>Close from inside</Button>
        </Sheet>
      </Scenario>

      <Scenario
        n="10.2"
        title="Refusing to close"
        checks={['open is always true: a swipe springs back', 'onRelease reports open=true']}
      >
        <RefusingDrawer />
      </Scenario>

      <Scenario
        n="10.3"
        title="Controller"
        checks={['These buttons open, close and resize a drawer that has no trigger', 'Its snap point follows']}
      >
        <Button onClick={() => controller.open()}>Open</Button>
        <Button onClick={() => controller.setSnapPoint(1)}>Full</Button>
        <Button onClick={() => controller.setSnapPoint('200px')}>200px</Button>
        <Sheet
          controller={controller}
          trigger={null}
          title="Remote controlled"
          snapPoints={['200px', 1]}
          modal={false}
          className="h-full max-h-[97%]"
        >
          <Button onClick={() => controller.close()}>Close</Button>
        </Sheet>
      </Scenario>

      <Scenario
        n="10.4"
        title="Dismiss callbacks"
        tags={['Keyboard', 'Mouse']}
        checks={['Escape and outside presses are logged before anything closes', 'With “block” on, neither closes it']}
      >
        <DismissCallbacks />
      </Scenario>
    </Section>
  );
}

function RefusingDrawer() {
  const log = useLog();
  const [mounted, setMounted] = React.useState(false);
  return (
    <>
      <Button onClick={() => setMounted((value) => !value)}>{mounted ? 'Remove it' : 'Show it'}</Button>
      {mounted ? (
        <Sheet
          open
          onOpenChange={(next, details) => log('refuse', `onOpenChange(${next}) ignored, reason=${details.reason}`)}
          onRelease={(_, open) => log('refuse', `onRelease(open=${open})`)}
          trigger={null}
          title="I won’t close"
          description="Use “Remove it” to get rid of me."
          modal={false}
        />
      ) : null}
    </>
  );
}

function DismissCallbacks() {
  const log = useLog();
  const [block, setBlock] = React.useState(false);
  return (
    <>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={block} onChange={(event) => setBlock(event.target.checked)} />
        Block
      </label>
      <Sheet
        trigger={<Open />}
        title="Dismiss callbacks"
        contentProps={{
          onEscapeKeyDown: (event) => {
            log('dismiss', 'onEscapeKeyDown');
            if (block) event.preventDefault();
          },
          onPointerDownOutside: (event) => {
            log('dismiss', 'onPointerDownOutside');
            if (block) event.preventDefault();
          },
          onInteractOutside: () => log('dismiss', 'onInteractOutside'),
        }}
      />
    </>
  );
}

/* Feel ---------------------------------------------------------------------------------- */

function Tuning() {
  return (
    <Section id="tuning" title="Feel" intro="Compare drivers and physics. Each opens the same drawer.">
      <Scenario
        n="11.1"
        title="Scroll-snap driver"
        tags={['iOS', 'Android']}
        checks={['driver="scroll-snap": uses native scrolling; compare the throw and the overscroll with the default']}
      >
        <Sheet trigger={<Open>Scroll-snap</Open>} title="Native scrolling" driver="scroll-snap" className="h-[70%]">
          <Filler paragraphs={6} />
        </Sheet>
        <Sheet trigger={<Open>Pointer</Open>} title="Pointer driver" driver="pointer" className="h-[70%]">
          <Filler paragraphs={6} />
        </Sheet>
      </Scenario>

      <Scenario
        n="11.2"
        title="Physics"
        checks={['Snappy, default and floaty springs', 'Floaty should overshoot a little after a throw']}
      >
        <Sheet trigger={<Open>Snappy</Open>} title="Snappy" physics={{ response: 0.22 }} className="h-[60%]" />
        <Sheet
          trigger={<Open>Default</Open>}
          title="Default (sheetPhysics.ios)"
          physics={sheetPhysics.ios}
          className="h-[60%]"
        />
        <Sheet
          trigger={<Open>Floaty</Open>}
          title="Floaty"
          physics={{ response: 0.5, momentumDampingRatio: 0.7 }}
          className="h-[60%]"
        />
      </Scenario>

      <Scenario
        n="11.3"
        title="Reduced motion"
        tags={['iOS', 'Android', 'Desktop']}
        checks={[
          'Turn on Reduce Motion in system settings, reload',
          'The drawer fades in place instead of sliding; dragging still works',
        ]}
      >
        <Sheet trigger={<Open />} title="Reduced motion" />
      </Scenario>
    </Section>
  );
}

/* Stress -------------------------------------------------------------------------------- */

function Stress() {
  return (
    <Section id="stress" title="Stress" intro="Try to break it.">
      <Scenario
        n="12.1"
        title="Rapid toggling"
        checks={['Toggles the drawer 8 times in a row, 60ms apart', 'It ends open, at rest, with one overlay']}
      >
        <RapidToggle />
      </Scenario>

      <Scenario
        n="12.2"
        title="Mash it"
        tags={['Touch', 'Mouse']}
        checks={[
          'Tap the trigger and the overlay as fast as you can',
          'Flick it open and closed repeatedly',
          'No stuck overlay, no frozen page',
        ]}
      >
        <Sheet trigger={<Open />} title="Mash me">
          <Filler paragraphs={1} />
        </Sheet>
      </Scenario>

      <Scenario n="12.3" title="Heavy content" checks={['500 rows: opening and dragging stay smooth']}>
        <Sheet trigger={<Open />} title="500 rows" className="h-[90%]" keyboardScroll>
          {Array.from({ length: 500 }, (_, index) => (
            <div key={index} className="py-2 border-b border-zinc-100 text-sm">
              Row {index + 1}
            </div>
          ))}
        </Sheet>
      </Scenario>

      <Scenario
        n="12.4"
        title="Unmount while open"
        checks={[
          'The drawer is removed 1.5s after opening',
          'The page is usable again: no inert page, no scroll lock, no dim',
        ]}
      >
        <UnmountWhileOpen />
      </Scenario>

      <Scenario
        n="12.5"
        title="Rotate and resize"
        tags={['iOS', 'Android', 'Desktop']}
        checks={['Open, then rotate the phone or resize the window', 'The drawer stays flush and keeps its snap point']}
      >
        <SnapDemo snapPoints={['200px', 0.6, 1]} />
      </Scenario>

      <Scenario
        n="12.6"
        title="Navigate away"
        checks={[
          'The link goes to another page while the drawer is open',
          'Back: this page works and scrolls normally',
        ]}
      >
        <Sheet trigger={<Open />} title="Navigate">
          <a href="/with-snap-points">Go to another page</a>
        </Sheet>
      </Scenario>
    </Section>
  );
}

function RapidToggle() {
  const [open, setOpen] = React.useState(false);
  const run = () => {
    for (let index = 0; index < 8; index++) {
      setTimeout(() => setOpen((value) => !value), index * 60);
    }
    setTimeout(() => setOpen(true), 8 * 60);
  };
  return (
    <>
      <Button onClick={run}>Run</Button>
      <Sheet open={open} onOpenChange={setOpen} trigger={null} title="Survived" />
    </>
  );
}

function UnmountWhileOpen() {
  const [mounted, setMounted] = React.useState(true);
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button
        onClick={() => {
          setMounted(true);
          setOpen(true);
          setTimeout(() => setMounted(false), 1500);
        }}
      >
        Open, then unmount
      </Button>
      {mounted ? <Sheet open={open} onOpenChange={setOpen} trigger={null} title="Going away in 1.5s" /> : null}
    </>
  );
}
