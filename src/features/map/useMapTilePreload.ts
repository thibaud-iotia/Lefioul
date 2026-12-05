import { useEffect } from 'react';
import type { Coordinates } from '../../domain/geo';

/** Longest wait for an idle moment before preloading anyway. */
const IDLE_TIMEOUT_MS = 4000;
/** Safari < 18 has no requestIdleCallback. */
const FALLBACK_DELAY_MS = 2000;

type Preloader = (center: Coordinates) => { cancel(): void };
const loadPreloader = (): Promise<Preloader> => import('./tilePreload').then((m) => m.preloadMapTab);

/**
 * Once `enabled` (the screen has what it needs from the network) and the browser is idle, fetches
 * the map tab's opening tiles around `position` (see tilePreload.ts), so the Carte tab opens
 * covered. Starts again when the position changes; stops when the screen unmounts. Leaflet
 * stays out of the caller's chunk: the preloader is imported on demand.
 */
export function useMapTilePreload(position: Coordinates | null | undefined, enabled: boolean, load: () => Promise<Preloader> = loadPreloader) {
  const lat = position?.lat;
  const lon = position?.lon;
  useEffect(() => {
    if (!enabled || lat === undefined || lon === undefined) return;
    let stopped = false;
    let preload: { cancel(): void } | undefined;
    const start = () => {
      if (document.visibilityState === 'hidden') return;
      load()
        .then((preloadMapTab) => {
          if (!stopped) preload = preloadMapTab({ lat, lon });
        })
        .catch(() => undefined); // offline with a stale chunk: the map loads its tiles itself
    };
    let cancelWait: () => void;
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(start, { timeout: IDLE_TIMEOUT_MS });
      cancelWait = () => window.cancelIdleCallback(id);
    } else {
      const id = setTimeout(start, FALLBACK_DELAY_MS);
      cancelWait = () => clearTimeout(id);
    }
    return () => {
      stopped = true;
      cancelWait();
      preload?.cancel();
    };
  }, [enabled, lat, lon, load]);
}
