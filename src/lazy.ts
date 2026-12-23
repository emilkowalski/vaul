/**
 * Code that only an open drawer needs, or only a touch screen, is loaded on its own: when a drawer
 * first mounts and the browser is idle, or when a drawer needs it, whichever comes first. Like UI
 * SDK's own sheet code, it's almost always there before anyone opens a drawer.
 */
export function lazy<Module>(load: () => Promise<Module>) {
  let scheduled = false;
  let loaded: Module | undefined;
  let loading: Promise<Module> | undefined;
  // A failed load, like a chunk gone after a deploy, is tried again the next time it's needed.
  const get = () =>
    (loading ??= load().then(
      (module) => (loaded = module),
      (error) => {
        loading = undefined;
        throw error;
      },
    ));

  return {
    /** Loads it once the browser is idle. */
    preload() {
      if (scheduled || loading || typeof window === 'undefined') return;
      scheduled = true;
      const idle = window.requestIdleCallback ?? ((run: () => void) => setTimeout(run, 1));
      idle(() => {
        scheduled = false;
        void get().catch(() => {});
      });
    },
    /**
     * Runs `attach` with the module, right away if it's loaded, otherwise once it is. Returns a
     * cleanup that undoes `attach`, or keeps it from running.
     */
    use(attach: (module: Module) => (() => void) | void) {
      if (loaded) return attach(loaded) ?? undefined;
      let cleanup: (() => void) | void;
      let cancelled = false;
      get().then(
        (module) => {
          if (!cancelled) cleanup = attach(module);
        },
        () => {},
      );
      return () => {
        cancelled = true;
        cleanup?.();
      };
    },
  };
}

/** What only the scroll-snap driver, on touch screens, needs. */
export const nativeScroll = lazy(() => import('./swipe-away'));

/** What only an open drawer needs, to lift other libraries' popups above it. */
export const foreignLayers = lazy(() => import('./foreign-layers'));

/** Visual viewport, form scrolling and on-screen keyboard handling. */
export const keyboard = lazy(() => import('./keyboard'));
