import L from 'leaflet';
import type { Coordinates } from '../../domain/geo';
import { CACHED_LOAD_MS, TILE_URL, TileScheduler } from './tiles';
import { MAP_TAB_ZOOM, SHEET_INSET } from './mapView';

/**
 * Map tab tiles, fetched from the home screen while the phone is idle, so the map opens covered.
 *
 * The tiles go through a `TileScheduler`: once loaded, their URLs are in the session set that the
 * map's own queue checks, so the map shows them at once (no queue, no fade), from the memory cache
 * or the service worker (cache-first, 14 days: a later session at the same place costs nothing).
 *
 * Two phases: the low-res layer of the opening view (~8-12 tiles, ~0.6 MB on a phone), which
 * covers the whole map; then, only if that went fast, the crisp retina tiles (~30-40 tiles, ~2 MB).
 * Nothing with Data Saver on (`navigator.connection.saveData`, Chromium; iOS has no such API) or
 * on a 2G link; the low-res layer only on 3G.
 */

/* ------------------------------------------------------------------------------------------------
 * Plan: the tiles of the map tab's opening view
 * ---------------------------------------------------------------------------------------------- */

export interface MapTabView {
  center: Coordinates;
  /** Size of the map in CSS px. */
  width: number;
  height: number;
  /** High-DPI screen: the map adds a crisp layer of 128 px CSS tiles fetched at zoom + 1. */
  retina: boolean;
  zoom?: number;
  /** CSS px hidden by the bottom sheet: the map is panned down by half of it. */
  bottomInset?: number;
}

export interface TilePlan {
  /** 256 px CSS tiles at the map zoom: the underlay on retina screens, the only layer otherwise. */
  lowRes: string[];
  /** 128 px CSS tiles fetched at zoom + 1 (retina screens; empty otherwise). */
  crisp: string[];
}

const crs = L.CRS.EPSG3857;

/**
 * URLs the map tab requests for its visible area when it opens on `center`, nearest the centre of
 * the map above the sheet first. Mirrors what `LeafletMap` does (setView, then panBy half the
 * sheet) and Leaflet's own grid maths (`GridLayer._getTiledPixelBounds`, `_pxBoundsToTileRange`),
 * rounding included. The underlay's prefetch ring is left out: it serves pans, not the first view.
 */
export function planMapTiles({ center, width, height, retina, zoom = MAP_TAB_ZOOM, bottomInset = SHEET_INSET }: MapTabView): TilePlan {
  if (!(width > 0 && height > 0)) return { lowRes: [], crisp: [] };
  const half = L.point(width / 2, height / 2);
  const offset = L.point(0, bottomInset / 2).round();
  // Map.setView: the pixel origin is rounded; panBy then moves the view by `offset`.
  const origin = crs.latLngToPoint(L.latLng(center.lat, center.lon), zoom).subtract(half).round();
  const viewCenter = origin.add(half).add(offset);
  // The tile layer reads the centre back as a LatLng and projects it again (float round trip).
  const pixelCenter = crs.latLngToPoint(crs.pointToLatLng(viewCenter, zoom), zoom).floor();
  const view = L.bounds(pixelCenter.subtract(half), pixelCenter.add(half));
  const focus = viewCenter.subtract(offset); // centre of the map above the sheet: the user's position

  const grid = (tileSize: number, urlZoom: number) => {
    const min = view.min!.divideBy(tileSize).floor();
    const max = view.max!.divideBy(tileSize).ceil().subtract([1, 1]);
    const count = 2 ** urlZoom;
    const tiles: { url: string; distance: number }[] = [];
    for (let y = min.y; y <= max.y; y++) {
      if (y < 0 || y >= count) continue;
      for (let x = min.x; x <= max.x; x++) {
        const tileCenter = L.point((x + 0.5) * tileSize, (y + 0.5) * tileSize);
        const url = L.Util.template(TILE_URL, { x: ((x % count) + count) % count, y, z: urlZoom });
        tiles.push({ url, distance: tileCenter.distanceTo(focus) });
      }
    }
    return tiles.sort((a, b) => a.distance - b.distance).map((t) => t.url);
  };

  return { lowRes: grid(256, zoom), crisp: retina ? grid(128, zoom + 1) : [] };
}

/* ------------------------------------------------------------------------------------------------
 * Preload
 * ---------------------------------------------------------------------------------------------- */

/** Subset of the Network Information API (Chromium only). */
export interface ConnectionInfo {
  saveData?: boolean;
  effectiveType?: string;
}

/**
 * The low-res phase counts as fast, and the crisp tiles follow, if its network tiles arrived within
 * `FAST_LINK_BASE_MS + n × FAST_LINK_MS_PER_TILE`: room for the server latency (~80-450 ms on
 * data.geopf.fr, a couple of rounds) plus 80 ms per ~60 kB tile, i.e. a link of about 6 Mbit/s.
 * Simulated 4G (15 Mbit/s) passes, weak 4G (4 Mbit/s) does not. Tuned with npm run bench:map.
 */
export const FAST_LINK_BASE_MS = 500;
export const FAST_LINK_MS_PER_TILE = 80;

/** Download slots for the preload: the map's queue minimum, and room to grow a little on a fast link. */
const PRELOAD_MIN_IN_FLIGHT = 6;
const PRELOAD_MAX_IN_FLIGHT = 8;

export type PreloadOutcome =
  /** Data Saver or a 2G link: nothing downloaded. */
  | 'skipped'
  /** Low-res layer only (3G, or the link was too slow for the crisp tiles). */
  | 'low-res'
  /** Both layers. */
  | 'complete'
  | 'cancelled';

export interface PreloadOptions {
  connection?: ConnectionInfo;
  /** Download queue; defaults to a gentle one whose loads count as session tiles for the map. */
  scheduler?: TileScheduler;
  /** Image factory (tests). */
  createImage?: () => HTMLImageElement;
}

export interface TilePreload {
  done: Promise<PreloadOutcome>;
  /** Stops the preload: queued tiles are never downloaded, the few in flight finish into the cache. */
  cancel(): void;
}

interface PhaseResult {
  /** Tiles that came from the network (not a cache). */
  network: number;
  /** From the first network download's start to the last one's end. */
  networkMs: number;
}

export function preloadMapTiles(plan: TilePlan, { connection, scheduler, createImage = () => document.createElement('img') }: PreloadOptions = {}): TilePreload {
  const type = connection?.effectiveType;
  if (connection?.saveData || type === 'slow-2g' || type === '2g' || !plan.lowRes.length) {
    return { done: Promise.resolve('skipped'), cancel: () => undefined };
  }
  // Not abortable: cancelling never stops a running download, and the home preview's <img> share the low-res ones.
  const queue = scheduler ?? new TileScheduler({ minInFlight: PRELOAD_MIN_IN_FLIGHT, maxInFlight: PRELOAD_MAX_IN_FLIGHT, abortable: false });
  const waiting = new Set<HTMLImageElement>();
  let cancelled = false;
  let resolveCancel: (outcome: PreloadOutcome) => void = () => undefined;
  const onCancel = new Promise<PreloadOutcome>((resolve) => (resolveCancel = resolve));

  const phase = (urls: string[]) =>
    new Promise<PhaseResult>((resolve) => {
      let left = urls.length;
      let network = 0;
      let first = Infinity;
      let last = -Infinity;
      if (!left) resolve({ network, networkMs: 0 });
      urls.forEach((url, i) => {
        const img = createImage();
        img.alt = '';
        img.crossOrigin = ''; // same CORS mode as the map's tiles (crossOrigin: true), so it reuses the response
        waiting.add(img);
        const settle = (ok: boolean) => {
          if (!waiting.delete(img)) return;
          const started = queue.startedAt(img);
          const ms = queue.loadMs(img);
          const now = performance.now();
          if (ok && started !== undefined && ms !== undefined && ms >= CACHED_LOAD_MS) {
            network += 1;
            first = Math.min(first, started);
            last = Math.max(last, now);
          }
          left -= 1;
          if (!left) resolve({ network, networkMs: network ? last - first : 0 });
        };
        img.addEventListener('load', () => settle(true), { once: true });
        img.addEventListener('error', () => settle(false), { once: true });
        // Same tier for the whole phase, in plan order (nearest the centre first).
        queue.request({ img, url, rank: () => (cancelled ? null : i), drop: () => settle(false) });
      });
    });

  const run = async (): Promise<PreloadOutcome> => {
    const low = await phase(plan.lowRes);
    if (cancelled) return 'cancelled';
    const fast = low.networkMs <= FAST_LINK_BASE_MS + low.network * FAST_LINK_MS_PER_TILE;
    if (!plan.crisp.length) return 'complete';
    if (type === '3g' || !fast) return 'low-res';
    await phase(plan.crisp);
    return cancelled ? 'cancelled' : 'complete';
  };

  return {
    done: Promise.race([run(), onCancel]),
    cancel() {
      if (cancelled) return;
      cancelled = true;
      // The tiles still downloading finish into the cache: the map tab, likely opening now, wants them.
      for (const img of waiting) if (!queue.downloading(img)) queue.cancel(img);
      waiting.clear();
      resolveCancel('cancelled');
    },
  };
}

/** Size of the map tab: the whole width, the screen height minus the tab bar. */
function mapTabSize(doc: Document) {
  const root = doc.documentElement;
  const tabBar = doc.querySelector('.tabbar')?.getBoundingClientRect().height ?? 0;
  return { width: root.clientWidth, height: root.clientHeight - tabBar };
}

/** Preloads the opening view of the map tab centred on `center`, from the current screen's metrics. */
export function preloadMapTab(center: Coordinates, win: Window = window): TilePreload {
  const { width, height } = mapTabSize(win.document);
  const plan = planMapTiles({ center, width, height, retina: L.Browser.retina });
  const connection = (win.navigator as Navigator & { connection?: ConnectionInfo }).connection;
  return preloadMapTiles(plan, { connection });
}
