/**
 * Service-worker lifecycle: make sure every client actually runs the latest deploy.
 *
 * Why: the default `registerSW.js` only registers the worker. An iOS home-screen app is
 * resumed, not re-navigated, so it kept running the precached old bundle for days
 * (e.g. the retired CARTO base map that shows an "API KEY REQUIRED" watermark).
 */

/** Runtime caches written by older builds. `map-tiles` held CARTO tiles. */
export const LEGACY_CACHES = ['map-tiles'] as const;
export const UPDATE_INTERVAL_MS = 60 * 60 * 1000;
/** A chunk-load failure within this window after a forced reload is not retried (no reload loop). */
export const RELOAD_GUARD_MS = 30_000;
const RELOAD_KEY = 'lefioul:chunk-reload-at';

interface RegisterOptions {
  immediate?: boolean;
  onRegisteredSW?: (swUrl: string, registration: ServiceWorkerRegistration | undefined) => void;
}
export type RegisterSW = (options: RegisterOptions) => unknown;

export interface PwaEnv {
  register: RegisterSW;
  win?: Window;
  doc?: Document;
  caches?: Pick<CacheStorage, 'delete'>;
  storage?: Pick<Storage, 'getItem' | 'setItem'>;
  reload?: () => void;
  now?: () => number;
}

/** Ask the browser to re-fetch sw.js; a new version then activates and the page reloads. */
function checkForUpdate(registration: ServiceWorkerRegistration, nav: Navigator) {
  if (registration.installing || nav.onLine === false) return;
  registration.update().catch(() => {
    /* offline / transient: next check will retry */
  });
}

export function setupPwa({
  register,
  win = window,
  doc = document,
  caches = win.caches,
  storage = win.sessionStorage,
  reload = () => win.location.reload(),
  now = Date.now,
}: PwaEnv): () => void {
  const cleanups: Array<() => void> = [];

  // registerType 'autoUpdate': the plugin reloads the page once a new worker activates.
  register({
    immediate: true,
    onRegisteredSW(_url, registration) {
      if (!registration) return;
      const check = () => checkForUpdate(registration, win.navigator);
      const onVisible = () => {
        if (doc.visibilityState === 'visible') check();
      };
      const timer = win.setInterval(check, UPDATE_INTERVAL_MS);
      doc.addEventListener('visibilitychange', onVisible);
      cleanups.push(() => {
        win.clearInterval(timer);
        doc.removeEventListener('visibilitychange', onVisible);
      });
    },
  });

  // A page still running an old index can request a lazy chunk the new worker purged.
  const onPreloadError = () => {
    let last = 0;
    try {
      last = Number(storage?.getItem(RELOAD_KEY) ?? 0);
      storage?.setItem(RELOAD_KEY, String(now()));
    } catch {
      /* storage unavailable: still reload once */
    }
    if (now() - last > RELOAD_GUARD_MS) reload();
  };
  win.addEventListener('vite:preloadError', onPreloadError);
  cleanups.push(() => win.removeEventListener('vite:preloadError', onPreloadError));

  for (const name of LEGACY_CACHES) {
    caches?.delete(name).catch(() => {
      /* best effort */
    });
  }

  return () => cleanups.forEach((fn) => fn());
}
