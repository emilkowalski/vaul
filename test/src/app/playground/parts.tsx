'use client';

import clsx from 'clsx';
import * as React from 'react';
import { Drawer, type DialogProps, type DrawerDirection } from 'vaul';

/* Event log ------------------------------------------------------------------------------- */

type Entry = { id: number; time: string; source: string; text: string };
const LogContext = React.createContext<(source: string, text: string) => void>(() => {});

export function LogProvider({ children }: { children: React.ReactNode }) {
  const [entries, setEntries] = React.useState<Entry[]>([]);
  const [open, setOpen] = React.useState(false);
  const id = React.useRef(0);
  const push = React.useCallback((source: string, text: string) => {
    const now = new Date();
    const time = `${now.toLocaleTimeString([], { hour12: false })}.${String(now.getMilliseconds()).padStart(3, '0')}`;
    setEntries((current) => [{ id: id.current++, time, source, text }, ...current].slice(0, 200));
  }, []);

  return (
    <LogContext.Provider value={push}>
      {children}
      <div id="playground-log" className="fixed bottom-3 right-3 z-50 flex flex-col items-end gap-2">
        {open ? (
          <div className="w-[min(92vw,380px)] max-h-[45vh] overflow-auto rounded-xl border border-zinc-200 bg-white/95 backdrop-blur p-3 shadow-lg text-[11px] font-mono">
            <div className="flex justify-between items-center mb-2 font-sans text-xs">
              <span className="font-medium">Events</span>
              <button className="text-zinc-500 underline" onClick={() => setEntries([])}>
                Clear
              </button>
            </div>
            {entries.length === 0 ? <p className="text-zinc-500">Nothing yet. Open a drawer.</p> : null}
            {entries.map((entry) => (
              <div key={entry.id} className="flex gap-2 py-0.5 border-b border-zinc-100 last:border-0">
                <span className="text-zinc-500 shrink-0">{entry.time}</span>
                <span className="text-zinc-500 shrink-0">{entry.source}</span>
                <span className="text-zinc-900 break-all">{entry.text}</span>
              </div>
            ))}
          </div>
        ) : null}
        <button
          onClick={() => setOpen((value) => !value)}
          className="rounded-full bg-zinc-900 text-white text-xs font-medium px-4 h-9 shadow-lg"
        >
          {open ? 'Hide events' : `Events (${entries.length})`}
        </button>
      </div>
    </LogContext.Provider>
  );
}

export const useLog = () => React.useContext(LogContext);

/** Root callbacks that write to the event log, for a drawer named `source`. */
export function useLogged(source: string): Partial<DialogProps> {
  const log = useLog();
  return {
    onOpenChange: (open, details) => log(source, `onOpenChange(${open}) reason=${details.reason}`),
    onClose: () => log(source, 'onClose'),
    onAnimationEnd: (open) => log(source, `onAnimationEnd(${open})`),
    onRelease: (_, open) => log(source, `onRelease(open=${open})`),
    setActiveSnapPoint: (snapPoint) => log(source, `setActiveSnapPoint(${JSON.stringify(snapPoint)})`),
  };
}

/* Layout ---------------------------------------------------------------------------------- */

export function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro?: string;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-16">
      <div className="mb-4">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        {intro ? <p className="text-sm text-zinc-500 mt-1 max-w-2xl">{intro}</p> : null}
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{children}</div>
    </section>
  );
}

type Tag = 'Touch' | 'Mouse' | 'Keyboard' | 'iOS' | 'Android' | 'Desktop' | 'Screen reader';

export function Scenario({
  n,
  title,
  checks,
  tags = [],
  children,
}: {
  n: string;
  title: string;
  checks: string[];
  tags?: Tag[];
  children: React.ReactNode;
}) {
  const [done, setDone] = React.useState(false);
  return (
    <div
      className={clsx(
        'rounded-xl border bg-white p-4 flex flex-col gap-3 transition-colors',
        done ? 'border-emerald-300 bg-emerald-50/40' : 'border-zinc-200',
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[11px] font-mono text-zinc-500">{n}</div>
          <h3 className="font-medium leading-snug">{title}</h3>
        </div>
        <label className="flex items-center gap-1.5 text-xs text-zinc-500 shrink-0 select-none">
          <input type="checkbox" checked={done} onChange={(event) => setDone(event.target.checked)} />
          Works
        </label>
      </div>
      {tags.length ? (
        <div className="flex flex-wrap gap-1">
          {tags.map((tag) => (
            <span
              key={tag}
              className="text-[10px] uppercase tracking-wide rounded bg-zinc-100 text-zinc-600 px-1.5 py-0.5"
            >
              {tag}
            </span>
          ))}
        </div>
      ) : null}
      <ul className="text-sm text-zinc-600 list-disc pl-4 space-y-1">
        {checks.map((check) => (
          <li key={check}>{check}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2 mt-auto pt-1">{children}</div>
    </div>
  );
}

export const buttonClass =
  'inline-flex items-center justify-center rounded-lg border border-zinc-200 bg-white hover:bg-zinc-50 active:bg-zinc-100 h-9 px-3 text-sm font-medium text-zinc-900 transition-colors';

export const Button = React.forwardRef<HTMLButtonElement, React.ComponentPropsWithoutRef<'button'>>(function Button(
  { className, ...props },
  ref,
) {
  return <button ref={ref} type="button" className={clsx(buttonClass, className)} {...props} />;
});

/* Drawer shell ---------------------------------------------------------------------------- */

const contentClass: Record<DrawerDirection, string> = {
  bottom: 'bottom-0 inset-x-0 mt-24 max-h-[96%] rounded-t-[10px] flex-col',
  top: 'top-0 inset-x-0 mb-24 max-h-[96%] rounded-b-[10px] flex-col-reverse',
  left: 'left-0 inset-y-0 w-[340px] max-w-[85vw] rounded-r-[10px] flex-row-reverse',
  right: 'right-0 inset-y-0 w-[340px] max-w-[85vw] rounded-l-[10px] flex-row',
};

export type SheetProps = DialogProps & {
  trigger: React.ReactNode;
  title: string;
  description?: string;
  children?: React.ReactNode;
  /** Extra classes on Drawer.Content, like a fixed height. */
  className?: string;
  contentProps?: React.ComponentProps<typeof Drawer.Content>;
  /** Shows Drawer.Handle. Defaults to on for top and bottom drawers. */
  handle?: boolean;
  /** Give scrollable content without controls a keyboard focus target. */
  keyboardScroll?: boolean;
  overlay?: boolean;
  /** Renders Overlay and Content inside Drawer.Portal, the v1 way. */
  portal?: boolean;
  nested?: boolean;
};

/** A drawer styled like Vaul's docs: white sheet, grey handle, 40% black overlay. */
export function Sheet({
  trigger,
  title,
  description,
  children,
  className,
  contentProps,
  handle,
  keyboardScroll = React.isValidElement(children) && children.type === Filler,
  overlay = true,
  portal = true,
  nested = false,
  direction = 'bottom',
  ...root
}: SheetProps) {
  const vertical = direction === 'top' || direction === 'bottom';
  const showHandle = handle ?? vertical;
  const Root = nested ? Drawer.NestedRoot : Drawer.Root;

  const parts = (
    <>
      {overlay ? <Drawer.Overlay className="fixed inset-0 bg-black/40" /> : null}
      <Drawer.Content
        {...contentProps}
        className={clsx(
          'fixed flex bg-white outline-none',
          contentClass[direction],
          className,
          contentProps?.className,
        )}
      >
        {showHandle ? <Drawer.Handle className="my-3 shrink-0" /> : null}
        <div className={clsx('flex flex-col min-h-0 min-w-0 flex-1', vertical ? '' : 'p-1')}>
          <div className="px-5 pt-2 pb-3 shrink-0">
            <Drawer.Title className="font-semibold text-zinc-900">{title}</Drawer.Title>
            {description ? (
              <Drawer.Description className="text-sm text-zinc-500 mt-1">{description}</Drawer.Description>
            ) : null}
          </div>
          <div
            className="px-5 pb-6 overflow-y-auto min-h-0 flex-1"
            {...(keyboardScroll && { tabIndex: 0, role: 'region', 'aria-label': title })}
          >
            {children}
          </div>
        </div>
      </Drawer.Content>
    </>
  );

  return (
    <Root direction={direction} {...root}>
      {trigger}
      {portal ? <Drawer.Portal>{parts}</Drawer.Portal> : parts}
    </Root>
  );
}

export function Open({ children = 'Open' }: { children?: React.ReactNode }) {
  return (
    <Drawer.Trigger asChild>
      <Button>{children}</Button>
    </Drawer.Trigger>
  );
}

export function CloseRow({ label = 'Close' }: { label?: string }) {
  return (
    <div className="flex gap-2 mt-4">
      <Drawer.Close asChild>
        <Button>{label}</Button>
      </Drawer.Close>
    </div>
  );
}

const sentences = [
  'Vaul is an unstyled drawer component for React that can be used as a Dialog replacement on tablet and mobile devices.',
  'It follows your finger one to one, and when you let go it keeps the speed you threw it with.',
  'A long, slow drag closes it once it passes the middle; a quick flick closes it from anywhere.',
  'Scroll this text. When it reaches the top, keep pulling down and the drawer takes over.',
  'The page behind should not move while you scroll in here, and should be where you left it after closing.',
];

export function Filler({ paragraphs = 6 }: { paragraphs?: number }) {
  return (
    <div className="space-y-3 text-sm text-zinc-600 leading-relaxed">
      {Array.from({ length: paragraphs }, (_, index) => (
        <p key={index}>
          <span className="font-mono text-zinc-500 mr-2">{index + 1}</span>
          {sentences[index % sentences.length]} {sentences[(index + 2) % sentences.length]}
        </p>
      ))}
    </div>
  );
}

export function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1 text-sm">
      <span className="text-zinc-500">{label}</span>
      {children}
    </label>
  );
}

export const inputClass =
  'h-10 rounded-lg border border-zinc-300 px-3 text-base bg-white outline-none focus:border-zinc-500 focus:ring-2 focus:ring-zinc-200';

/* Device info ----------------------------------------------------------------------------- */

export function DeviceInfo() {
  const [info, setInfo] = React.useState<string[]>([]);
  React.useEffect(() => {
    const read = () => {
      const media = (query: string) => window.matchMedia(query).matches;
      setInfo([
        `${window.innerWidth}×${window.innerHeight}`,
        `dpr ${window.devicePixelRatio}`,
        media('(pointer: coarse)') ? 'touch' : 'mouse',
        media('(hover: hover)') ? 'hover' : 'no hover',
        media('(prefers-reduced-motion: reduce)') ? 'reduced motion' : 'full motion',
        media('(display-mode: standalone)') ? 'standalone' : 'browser',
        navigator.userAgent.match(/(iPhone|iPad|Android|Macintosh|Windows|Linux)/)?.[0] ?? 'unknown OS',
      ]);
    };
    read();
    window.addEventListener('resize', read);
    return () => window.removeEventListener('resize', read);
  }, []);
  return (
    <div className="flex flex-wrap gap-1.5">
      {info.map((item) => (
        <span key={item} className="text-[11px] font-mono rounded-full bg-zinc-100 text-zinc-600 px-2 py-0.5">
          {item}
        </span>
      ))}
    </div>
  );
}
