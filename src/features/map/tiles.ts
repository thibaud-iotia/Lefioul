import L from 'leaflet';

/**
 * Plan IGN v2 (Géoplateforme, Etalab 2.0): free, no API key, France + DROM, PNG only, HTTP/2.
 * (CARTO basemaps now answer every keyless request with an "API KEY REQUIRED" tile.)
 * One layer for both themes: dark mode is a CSS filter on the tile pane (map.css).
 */
export const TILE_URL =
  'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2' +
  '&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';
export const ATTRIBUTION = '&copy; <a href="https://www.ign.fr/" target="_blank" rel="noopener">IGN</a>';

/** Plan IGN v2 goes down to zoom 19. */
const MAX_ZOOM = 19;

/**
 * Prefetch ring (CSS px) loaded around the visible map by the low-res underlay. 128 px, about
 * half a 256 px underlay tile, keeps the extra requests near +50 %: a slow pan finds its edges
 * ready, a fast fling sees blurry map, never empty squares.
 */
export const UNDERLAY_PREFETCH_PX = 128;

/**
 * Tile downloads in flight at once on the interactive map. Plan IGN tiles are 30-90 kB PNGs and
 * HTTP/2 shares the link evenly between streams: firing the 50+ requests of a retina screen at
 * once delays every tile until nearly all of them have arrived (simulated 4G: map blank for 2 s,
 * then filled in one go). A few at a time arrive one after the other, in priority order (see
 * `tileRank`). The right number depends on the link (bandwidth × server latency of ~200 ms): the
 * queue starts low and adapts, see `TileScheduler`. Tuned with tests/bench (npm run bench:map).
 */
export const MIN_TILES_IN_FLIGHT = 6;
export const MAX_TILES_IN_FLIGHT = 16;
/** A tile downloaded this fast while others wait: the link keeps up, one more slot. */
export const FAST_TILE_MS = 400;
/** A tile this slow: tiles are queuing on the link, a quarter fewer slots. */
export const SLOW_TILE_MS = 700;

/**
 * During a pinch, downloads start once the fingers have held still this long. A fast pinch-out
 * crosses a zoom level every ~100 ms: the tiles of a level it only passes through, and those its
 * edges reveal on the way, would be stopped before they arrive. The snap at the end of the pinch,
 * on the final level, starts them at once.
 */
export const PINCH_SETTLE_MS = 150;

/** A tile that loads faster than this came from a cache: shown at once instead of fading in. */
export const CACHED_LOAD_MS = 50;
/** Leaflet's tile fade-in (GridLayer._updateOpacity). */
const FADE_MS = 200;

/* ------------------------------------------------------------------------------------------------
 * Download queue
 * ---------------------------------------------------------------------------------------------- */

/**
 * Ranks are `tier * RANK_TIER + distance`. Tiers, low-res then crisp for each area: 0-1 on screen,
 * 2-3 under the bottom sheet, 4-5 prefetch ring (from `PREFETCH_TIER` up: capped slots).
 */
export const RANK_TIER = 1e6;
export const OBSCURED_TIER = 2;
export const PREFETCH_TIER = 4;

export interface TileRequest {
  img: HTMLImageElement;
  url: string;
  /** Download priority, lower first; null once the tile is no longer wanted. */
  rank(): number | null;
  /** The request left the queue unloaded because `rank()` returned null. */
  drop(): void;
}

/**
 * Downloads a tile's bytes. A fetch, not the <img> itself: aborting it really stops the transfer.
 * WebKit (iOS Safari) keeps downloading an <img> whose src Leaflet swaps out to cancel it, so on a
 * fast zoom-out the zoom levels the map only passed through kept the link busy for seconds.
 * Same CORS mode as `crossOrigin: true` images; the response lands in the HTTP cache (Plan IGN:
 * max-age of 3 weeks) and the service worker's tile cache.
 */
export type TileFetcher = (url: string, signal: AbortSignal) => Promise<Blob>;

export const fetchTile: TileFetcher = async (url, signal) => {
  const res = await fetch(url, { signal, mode: 'cors', credentials: 'same-origin' });
  if (!res.ok) throw new Error(`tile HTTP ${res.status}`);
  return res.blob();
};

/** Tile URLs loaded during this session: the memory/HTTP cache or the service worker answers them. */
const sessionTiles = new Set<string>();
const SESSION_TILES_MAX = 4000;

export interface TileSchedulerOptions {
  /** Range of the adaptive download limit (equal values: fixed limit). */
  minInFlight?: number;
  maxInFlight?: number;
  /** A request that neither loads nor fails within this many ms gives its slot back. */
  stallMs?: number;
  /** URLs known to be cached: they skip the queue. Defaults to the tiles loaded this session. */
  cached?: Set<string>;
  /** Network download (tests). */
  fetchTile?: TileFetcher;
  /**
   * Network tiles are fetched, so that `cancel` stops their transfer (default). `false`: the image
   * downloads its URL itself, for a queue that never stops a running download (the home preload):
   * two <img> of one URL share a single request in flight, a fetch and an <img> download it twice,
   * and the home preview's own tiles are the preload's low-res ones.
   */
  abortable?: boolean;
}

/**
 * Map-wide download queue for tile images: at most `limit` network requests at once, handed out by
 * rank each time a slot frees up, so the first paint and each pan get the tiles that matter first
 * instead of all of them late. Off-screen (prefetch) tiles may hold half the slots at most, so a
 * pan's visible tiles never wait behind them. Tiles already loaded this session skip the queue.
 *
 * Network tiles are fetched (see `fetchTile`), then shown from memory: a slot is held exactly as long
 * as a transfer uses the link, and a tile that leaves the map aborts its transfer, in every browser
 * (unless `abortable: false`).
 *
 * `limit` starts at `minInFlight` (slow 4G: more would only share the same bandwidth) and grows by
 * one for each tile downloaded within `FAST_TILE_MS` while others wait (5G, Wi-Fi: the server
 * latency, not the link, is the bottleneck), down by a quarter after a tile slower than
 * `SLOW_TILE_MS`. Halved once everything is loaded.
 */
export class TileScheduler {
  readonly minInFlight: number;
  readonly maxInFlight: number;
  /** Current download limit. */
  limit: number;
  private readonly stallMs: number;
  private readonly cached: Set<string>;
  private readonly fetchTile: TileFetcher;
  private readonly abortable: boolean;
  private queue: TileRequest[] = [];
  /** Slots: downloads counted against `limit` (a stalled one gives its slot back but keeps going). */
  private inFlight = new Map<HTMLImageElement, { timer: ReturnType<typeof setTimeout>; prefetch: boolean }>();
  /** Every transfer still running, stalled ones included, so that `cancel` can stop it. */
  private downloads = new Map<HTMLImageElement, AbortController>();
  private started = new WeakMap<HTMLImageElement, number>();
  /** How long each fetched tile took to arrive (decoding the image comes on top). */
  private fetchMs = new WeakMap<HTMLImageElement, number>();
  private flushQueued = false;
  private holdTimer: ReturnType<typeof setTimeout> | undefined;

  constructor({
    minInFlight = MIN_TILES_IN_FLIGHT,
    maxInFlight = MAX_TILES_IN_FLIGHT,
    stallMs = 10_000,
    cached = sessionTiles,
    fetchTile: fetcher = fetchTile,
    abortable = true,
  }: TileSchedulerOptions = {}) {
    this.minInFlight = Math.min(minInFlight, maxInFlight);
    this.maxInFlight = maxInFlight;
    this.limit = this.minInFlight;
    this.stallMs = stallMs;
    this.cached = cached;
    this.fetchTile = fetcher;
    this.abortable = abortable;
  }

  /** Requests waiting for a slot. */
  get queued() {
    return this.queue.length;
  }

  /** Network requests in flight. */
  get active() {
    return this.inFlight.size;
  }

  /** The tile's network download is running (it may have given its slot back after a stall). */
  downloading(img: HTMLImageElement) {
    return this.downloads.has(img);
  }

  request(req: TileRequest) {
    if (this.cached.has(req.url)) {
      this.load(req, false, false);
      return;
    }
    this.queue.push(req);
    this.scheduleFlush();
  }

  /** The tile left the map: forget it, or stop its download and free its slot. */
  cancel(img: HTMLImageElement) {
    const i = this.queue.findIndex((r) => r.img === img);
    if (i !== -1) this.queue.splice(i, 1);
    const download = this.downloads.get(img);
    if (download) {
      this.downloads.delete(img);
      download.abort();
    }
    this.release(img);
  }

  /** Starts no download for `ms` (tiles keep queuing, cached ones still show): the map is zooming through levels. */
  hold(ms: number) {
    clearTimeout(this.holdTimer);
    this.holdTimer = setTimeout(() => this.resume(), ms);
  }

  /** Ends a `hold`. */
  resume() {
    if (this.holdTimer === undefined) return;
    clearTimeout(this.holdTimer);
    this.holdTimer = undefined;
    this.scheduleFlush();
  }

  /** Downloads are on `hold`. */
  get held() {
    return this.holdTimer !== undefined;
  }

  /** `performance.now()` when the tile's download started, if it has. */
  startedAt(img: HTMLImageElement) {
    return this.started.get(img);
  }

  /**
   * How long the tile took to load, to call at its `load` event: the download alone for a fetched
   * tile, so that a cache answer stays under `CACHED_LOAD_MS` whatever decoding costs.
   */
  loadMs(img: HTMLImageElement) {
    const started = this.started.get(img);
    return started === undefined ? undefined : (this.fetchMs.get(img) ?? performance.now() - started);
  }

  private scheduleFlush() {
    if (this.flushQueued) return;
    this.flushQueued = true;
    // Deferred, so the tiles that every layer adds on one map event are ranked together.
    queueMicrotask(() => {
      this.flushQueued = false;
      this.flush();
    });
  }

  private flush() {
    let free = this.limit - this.inFlight.size;
    if (free <= 0 || !this.queue.length || this.held) return;
    let prefetchFree = Math.ceil(this.limit / 2);
    for (const slot of this.inFlight.values()) if (slot.prefetch) prefetchFree -= 1;

    const ranked: [number, TileRequest][] = [];
    const dropped: TileRequest[] = [];
    for (const req of this.queue) {
      const rank = req.rank();
      if (rank === null) dropped.push(req);
      else ranked.push([rank, req]);
    }
    ranked.sort((a, b) => a[0] - b[0]);

    const start: [TileRequest, boolean][] = [];
    this.queue = [];
    for (const [rank, req] of ranked) {
      const prefetch = rank >= PREFETCH_TIER * RANK_TIER;
      if (free > 0 && (!prefetch || prefetchFree > 0)) {
        start.push([req, prefetch]);
        free -= 1;
        if (prefetch) prefetchFree -= 1;
      } else {
        this.queue.push(req);
      }
    }
    for (const req of dropped) req.drop();
    for (const [req, prefetch] of start) this.load(req, true, prefetch);
  }

  private load({ img, url }: TileRequest, network: boolean, prefetch: boolean) {
    const start = performance.now();
    this.started.set(img, start);
    if (network) this.inFlight.set(img, { timer: setTimeout(() => this.release(img), this.stallMs), prefetch });
    if (!network || !this.abortable) {
      // A cache hit reads straight from the HTTP cache or the service worker; a network one holds its slot until loaded.
      img.addEventListener(
        'load',
        () => {
          // Leaflet swaps in an empty image to abort a tile: that one loads too, but caches nothing.
          if (img.getAttribute('src') === url) {
            this.remember(url);
            if (this.inFlight.has(img)) this.adapt(performance.now() - start);
          }
          this.release(img);
        },
        { once: true },
      );
      img.addEventListener('error', () => this.release(img), { once: true });
      img.src = url;
      return;
    }
    const download = new AbortController();
    this.downloads.set(img, download);
    this.fetchTile(url, download.signal).then(
      (blob) => {
        if (download.signal.aborted) return;
        const ms = performance.now() - start;
        this.fetchMs.set(img, ms);
        this.downloads.delete(img);
        this.remember(url);
        if (this.inFlight.has(img)) this.adapt(ms);
        this.release(img);
        const objectUrl = URL.createObjectURL(blob);
        const revoke = () => URL.revokeObjectURL(objectUrl);
        img.addEventListener('load', revoke, { once: true });
        img.addEventListener('error', revoke, { once: true });
        img.src = objectUrl;
      },
      () => {
        if (download.signal.aborted) return;
        this.downloads.delete(img);
        this.release(img);
        // Leaflet's tile error path, as for a failed <img>.
        img.dispatchEvent(new Event('error'));
      },
    );
  }

  private adapt(ms: number) {
    if (ms <= FAST_TILE_MS && this.queue.length) this.limit = Math.min(this.maxInFlight, this.limit + 1);
    else if (ms >= SLOW_TILE_MS) this.limit = Math.max(this.minInFlight, Math.floor(this.limit * 0.75));
  }

  private remember(url: string) {
    this.cached.add(url);
    if (this.cached.size > SESSION_TILES_MAX) this.cached.delete(this.cached.values().next().value!);
  }

  private release(img: HTMLImageElement) {
    const slot = this.inFlight.get(img);
    if (!slot) return;
    clearTimeout(slot.timer);
    this.inFlight.delete(img);
    // All done: the next burst (a pan, maybe on another network) starts more cautious.
    if (!this.inFlight.size && !this.queue.length) this.limit = Math.max(this.minInFlight, Math.ceil(this.limit / 2));
    this.scheduleFlush();
  }
}

/* ------------------------------------------------------------------------------------------------
 * Tile layer
 * ---------------------------------------------------------------------------------------------- */

export interface PrefetchTileLayerOptions extends L.TileLayerOptions {
  /** Extra CSS px loaded on every side of the viewport. */
  prefetchMargin?: number;
  /** Shared download queue (interactive map). Without one, tiles load as in stock Leaflet. */
  scheduler?: TileScheduler;
  /** Low-res layer: its tiles cover the screen 4× faster, so they go out before the crisp ones. */
  lowRes?: boolean;
  /** CSS px at the bottom of the map hidden by an overlay (bottom sheet): loaded after the rest. */
  obscuredBottom?: () => number;
}

type TileRecord = { el: HTMLElement; coords: L.Coords; current: boolean; loaded?: number };

interface TileLayerInternals {
  _abortLoading(): void;
  _resetView(e?: { pinch?: boolean }): void;
  _animateZoom(e: L.ZoomAnimEvent): void;
  _getTiledPixelBounds(center: L.LatLng): L.Bounds;
  _removeTile(key: string): void;
  _tileReady(coords: L.Coords, err: Error | undefined, tile: HTMLElement): void;
}
const stock = L.TileLayer.prototype as unknown as TileLayerInternals;

/**
 * TileLayer for the base map:
 * - `prefetchMargin`: also loads tiles within that many CSS px around the viewport (Leaflet loads
 *   only the visible grid; `keepBuffer` affects pruning, not loading);
 * - `scheduler`: downloads through a shared priority queue instead of all at once;
 * - with a scheduler, tiles that come back from a cache appear at once instead of fading in
 *   square by square.
 */
export class PrefetchTileLayer extends L.TileLayer {
  declare options: PrefetchTileLayerOptions;

  constructor(urlTemplate: string, options?: PrefetchTileLayerOptions) {
    super(urlTemplate, options);
  }

  _getTiledPixelBounds(center: L.LatLng): L.Bounds {
    const base = stock._getTiledPixelBounds.call(this, center);
    const margin = this.options.prefetchMargin ?? 0;
    const viewWidth = this._map.getSize().x;
    if (!margin || !viewWidth) return base;
    // `base` is in tile-zoom pixels; convert the CSS margin with the current zoom scale.
    const pad = margin * ((base.max!.x - base.min!.x) / viewWidth);
    return L.bounds(base.min!.subtract([pad, pad]), base.max!.add([pad, pad]));
  }

  createTile(coords: L.Coords, done: L.DoneCallback): HTMLElement {
    const scheduler = this.options.scheduler;
    if (!scheduler) return super.createTile(coords, done);
    // Same <img> as Leaflet's TileLayer.createTile, but the queue sets its src.
    const img = document.createElement('img');
    L.DomEvent.on(img, 'load', L.Util.bind(this._tileOnLoad, this, done, img));
    L.DomEvent.on(img, 'error', L.Util.bind(this._tileOnError, this, done, img));
    if (this.options.crossOrigin || this.options.crossOrigin === '') {
      img.crossOrigin = this.options.crossOrigin === true ? '' : this.options.crossOrigin;
    }
    if (typeof this.options.referrerPolicy === 'string') img.referrerPolicy = this.options.referrerPolicy;
    img.alt = '';
    // Leaflet files the tile under its unwrapped coords; they differ from `coords` only across the antimeridian.
    const hint = this._tileCoordsToKey(coords);
    scheduler.request({
      img,
      url: this.getTileUrl(coords),
      rank: () => this.tileRank(img, hint),
      drop: () => {
        const key = this.keyOf(img, hint);
        if (key) this._removeTile(key);
      },
    });
    return img;
  }

  private keyOf(img: HTMLElement, hint?: string): string | undefined {
    if (hint && this._tiles[hint]?.el === img) return hint;
    for (const key in this._tiles) if (this._tiles[key]!.el === img) return key;
    return undefined;
  }

  /**
   * Queue order: on-screen low-res tiles (they cover the screen fastest), on-screen crisp tiles,
   * then the same under the bottom sheet (it slides into view when the map is dragged up), then in
   * the prefetch ring; nearest the centre of the unobscured map first. Null once the tile left the area to load (pan back, zoom): it is
   * dropped without being downloaded.
   */
  tileRank(img: HTMLElement, hint?: string): number | null {
    const key = this.keyOf(img, hint);
    const tile = key ? (this._tiles[key] as unknown as TileRecord) : undefined;
    const map = this._map;
    if (!map || !tile || !tile.current || tile.coords.z !== this._tileZoom) return null;
    const center = map.getCenter();
    const size = this.getTileSize();
    const { x, y } = tile.coords;
    const rect = L.bounds([x * size.x, y * size.y], [(x + 1) * size.x, (y + 1) * size.y]);
    if (!this._getTiledPixelBounds(center).overlaps(rect)) return null;

    const view = stock._getTiledPixelBounds.call(this, center);
    const scale = (view.max!.x - view.min!.x) / (map.getSize().x || 1); // tile px per CSS px
    const hidden = Math.max(0, this.options.obscuredBottom?.() ?? 0) * scale;
    const seen = L.bounds(view.min!, L.point(view.max!.x, Math.max(view.min!.y + 1, view.max!.y - hidden)));
    const distance = rect.getCenter().distanceTo(seen.getCenter()) / scale;
    const area = seen.overlaps(rect) ? 0 : view.overlaps(rect) ? OBSCURED_TIER : PREFETCH_TIER;
    const tier = area + (this.options.lowRes ? 0 : 1);
    return tier * RANK_TIER + distance;
  }

  /**
   * Map `zoom` event. Each step of a pinch puts the queue on hold (`PINCH_SETTLE_MS`); any other
   * zoom (the pinch's final snap included) is where the map stays: downloads go.
   */
  _resetView(e?: { pinch?: boolean }) {
    stock._resetView.call(this, e);
    const scheduler = this.options.scheduler;
    if (!scheduler) return;
    if (e?.pinch) scheduler.hold(PINCH_SETTLE_MS);
    else scheduler.resume();
  }

  /** Zoom animation (double tap, end of a pinch): its target level is final. */
  _animateZoom(e: L.ZoomAnimEvent) {
    stock._animateZoom.call(this, e);
    this.options.scheduler?.resume();
  }

  /**
   * The tile zoom changed: stock Leaflet aborts the old levels' images still loading, i.e. with a
   * src and not `complete`. Through the queue a tile has no src until its bytes arrived, so it
   * would neither be aborted nor leave the map: remove every unloaded tile of another level, which
   * also stops its download. Loaded ones stay, as stock, to cover the map until the new level loads.
   */
  _abortLoading() {
    if (!this.options.scheduler) return stock._abortLoading.call(this);
    for (const key in this._tiles) {
      const tile = this._tiles[key] as unknown as TileRecord;
      if (tile.coords.z !== this._tileZoom && tile.loaded === undefined) this._removeTile(key);
    }
  }

  _removeTile(key: string) {
    const tile = this._tiles[key];
    if (tile) this.options.scheduler?.cancel(tile.el as HTMLImageElement);
    stock._removeTile.call(this, key);
  }

  _tileReady(coords: L.Coords, err: Error | undefined, img: HTMLElement) {
    stock._tileReady.call(this, coords, err, img);
    const ms = this.options.scheduler?.loadMs(img as HTMLImageElement);
    const tile = this._tiles[this._tileCoordsToKey(coords)] as unknown as TileRecord | undefined;
    if (err || ms === undefined || tile?.el !== img || tile.loaded === undefined) return;
    if (ms < CACHED_LOAD_MS) {
      // Cache hit: skip the 200 ms fade, so a revisited area shows whole instead of square by square.
      tile.loaded -= FADE_MS;
      L.DomUtil.setOpacity(img, 1);
    }
  }
}

/* ------------------------------------------------------------------------------------------------
 * Base map
 * ---------------------------------------------------------------------------------------------- */

export interface BaseLayerConfig {
  /** Pannable map (map tab) vs static preview (home card, station page). */
  interactive: boolean;
  /** High-DPI screen: defaults to Leaflet's own detection, used by `detectRetina`. */
  retina?: boolean;
  /** CSS px at the bottom of the map hidden by the bottom sheet (interactive map). */
  obscuredBottom?: () => number;
  /** Download limit range (tests). */
  minInFlight?: number;
  maxInFlight?: number;
}

/**
 * Base-map layers, bottom first.
 *
 * - `tiles-crisp`: `detectRetina`, i.e. 128 px CSS tiles fetched at zoom + 1, so the map
 *   and street names stay sharp on phones (4× the tiles of a 1× map).
 * - `tiles-underlay` (interactive map on retina screens only): the same map at 256 px CSS tiles,
 *   which takes ¼ of the requests, plus a prefetch ring. It fills in first and shows
 *   through wherever a crisp tile hasn't arrived yet. On a 1× screen it would duplicate the crisp layer.
 *
 * On the interactive map the layers download through one queue (see `TileScheduler`): the
 * underlay covers the screen first, then the crisp tiles sharpen it, centre first. Static
 * previews load like stock Leaflet.
 *
 * Both layers load *during* a pan (`updateWhenIdle: false`). Leaflet's mobile default waits for
 * the finger to lift, then fetches the whole screen at once.
 */
export function createBaseLayers({ interactive, retina = L.Browser.retina, obscuredBottom, minInFlight, maxInFlight }: BaseLayerConfig): L.TileLayer[] {
  const common: PrefetchTileLayerOptions = {
    crossOrigin: true, // real CORS 200s, so the service worker can cache them (vite.config.ts)
    updateWhenIdle: false,
    updateInterval: 100,
    keepBuffer: 3,
  };
  const crispOptions: PrefetchTileLayerOptions = {
    ...common,
    attribution: ATTRIBUTION,
    maxZoom: MAX_ZOOM,
    detectRetina: true,
    className: 'tiles-crisp',
    zIndex: 2,
  };
  if (!interactive) return [new PrefetchTileLayer(TILE_URL, crispOptions)];

  const scheduler = new TileScheduler({ minInFlight, maxInFlight });
  const crisp = new PrefetchTileLayer(TILE_URL, { ...crispOptions, scheduler, obscuredBottom });
  if (!retina) return [crisp];

  const underlay = new PrefetchTileLayer(TILE_URL, {
    ...common,
    // Same zoom ceiling as the crisp layer, which loses one level to detectRetina's zoom + 1.
    maxZoom: MAX_ZOOM - 1,
    prefetchMargin: UNDERLAY_PREFETCH_PX,
    lowRes: true,
    scheduler,
    obscuredBottom,
    className: 'tiles-underlay',
    zIndex: 1,
  });
  return [underlay, crisp];
}
