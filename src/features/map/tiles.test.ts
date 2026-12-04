import L from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ATTRIBUTION,
  createBaseLayers,
  FAST_TILE_MS,
  MAX_TILES_IN_FLIGHT,
  MIN_TILES_IN_FLIGHT,
  OBSCURED_TIER,
  PREFETCH_TIER,
  PrefetchTileLayer,
  RANK_TIER,
  SLOW_TILE_MS,
  TILE_URL,
  TileScheduler,
  UNDERLAY_PREFETCH_PX,
  type PrefetchTileLayerOptions,
  type TileRequest,
} from './tiles';

type Internals = { _getTiledPixelBounds(center: L.LatLng): L.Bounds };
const tiledBounds = (layer: L.TileLayer, map: L.Map) => (layer as unknown as Internals)._getTiledPixelBounds(map.getCenter());

type Tile = { el: HTMLImageElement; coords: L.Coords; current: boolean; loaded?: number };
const tilesOf = (layer: L.TileLayer) => Object.values((layer as unknown as { _tiles: Record<string, Tile> })._tiles);
const requested = (layer: L.TileLayer) => tilesOf(layer).filter((t) => t.el.getAttribute('src'));
const opts = (layer: L.TileLayer) => layer.options as PrefetchTileLayerOptions;

/** Runs the scheduler's deferred flushes. */
async function microtasks() {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe('createBaseLayers', () => {
  it('interactive map on a retina screen: low-res underlay below the crisp retina layer', () => {
    const layers = createBaseLayers({ interactive: true, retina: true });
    expect(layers).toHaveLength(2);
    const [underlay, crisp] = layers as [L.TileLayer, L.TileLayer];

    expect(underlay.options).toMatchObject({ className: 'tiles-underlay', zIndex: 1, prefetchMargin: UNDERLAY_PREFETCH_PX, maxZoom: 18, lowRes: true });
    expect(underlay.options.detectRetina).toBeFalsy();
    expect(underlay.options.attribution).toBeFalsy(); // credited once, by the crisp layer

    expect(crisp.options).toMatchObject({ className: 'tiles-crisp', zIndex: 2, detectRetina: true, attribution: ATTRIBUTION });
    expect(opts(crisp).prefetchMargin).toBeFalsy();
    expect(opts(crisp).lowRes).toBeFalsy();
  });

  it('interactive map: both layers download through one shared queue, told about the bottom sheet', () => {
    const obscuredBottom = () => 150;
    const [underlay, crisp] = createBaseLayers({ interactive: true, retina: true, obscuredBottom });
    expect(opts(underlay!).scheduler).toBeInstanceOf(TileScheduler);
    expect(opts(crisp!).scheduler).toBe(opts(underlay!).scheduler);
    expect(opts(underlay!).obscuredBottom).toBe(obscuredBottom);
    expect(opts(crisp!).obscuredBottom).toBe(obscuredBottom);
    expect(opts(crisp!).scheduler!.limit).toBe(MIN_TILES_IN_FLIGHT);

    const [single] = createBaseLayers({ interactive: true, retina: false });
    expect(opts(single!).scheduler).toBeInstanceOf(TileScheduler);
  });

  it('static previews load like stock Leaflet: no queue', () => {
    const [preview] = createBaseLayers({ interactive: false, retina: true });
    expect(opts(preview!).scheduler).toBeUndefined();
  });

  it.each([
    ['1× screen (underlay would duplicate the crisp layer)', { interactive: true, retina: false }],
    ['static preview (never panned)', { interactive: false, retina: true }],
  ])('%s: crisp layer only', (_, config) => {
    const layers = createBaseLayers(config);
    expect(layers).toHaveLength(1);
    expect(layers[0]!.options).toMatchObject({ className: 'tiles-crisp', attribution: ATTRIBUTION });
  });

  it('every layer loads during a pan, over CORS, from keyless Plan IGN', () => {
    for (const layer of createBaseLayers({ interactive: true, retina: true })) {
      // Leaflet's mobile default (updateWhenIdle) only fetches once the finger lifts.
      expect(layer.options.updateWhenIdle).toBe(false);
      expect(layer.options.updateInterval).toBeLessThanOrEqual(100);
      expect(layer.options.crossOrigin).toBe(true);
      expect((layer as unknown as { _url: string })._url).toBe(TILE_URL);
    }
    expect(TILE_URL).toMatch(/^https:\/\/data\.geopf\.fr\/wmts\?.*LAYER=GEOGRAPHICALGRIDSYSTEMS\.PLANIGNV2/);
  });
});

describe('PrefetchTileLayer', () => {
  let map: L.Map | undefined;
  afterEach(() => {
    map?.remove();
    map = undefined;
  });

  function setup(zoom: number) {
    const el = document.createElement('div');
    document.body.appendChild(el);
    map = L.map(el, { zoomAnimation: false, fadeAnimation: false });
    map.getSize = () => L.point(400, 800); // jsdom has no layout
    map.setView([45.764, 4.8357], zoom);
    return map;
  }

  it('without a margin it matches the stock Leaflet grid (visible tiles only)', () => {
    const m = setup(14);
    const stock = L.tileLayer(TILE_URL).addTo(m);
    const prefetch = new PrefetchTileLayer(TILE_URL).addTo(m);
    expect(tiledBounds(prefetch, m)).toEqual(tiledBounds(stock, m));
  });

  it('extends the loaded area by the margin on every side', () => {
    const m = setup(14);
    const base = tiledBounds(L.tileLayer(TILE_URL).addTo(m), m);
    const padded = tiledBounds(new PrefetchTileLayer(TILE_URL, { prefetchMargin: 128 }).addTo(m), m);
    expect(padded.min!.x).toBeCloseTo(base.min!.x - 128);
    expect(padded.min!.y).toBeCloseTo(base.min!.y - 128);
    expect(padded.max!.x).toBeCloseTo(base.max!.x + 128);
    expect(padded.max!.y).toBeCloseTo(base.max!.y + 128);
  });

  it('converts the CSS margin into tile-zoom pixels when tiles are over-zoomed', () => {
    const m = setup(14);
    // Native tiles stop at 13: each tile pixel covers 2 CSS px, so 128 CSS px = 64 tile px.
    const o = { maxNativeZoom: 13 };
    const base = tiledBounds(L.tileLayer(TILE_URL, o).addTo(m), m);
    const padded = tiledBounds(new PrefetchTileLayer(TILE_URL, { ...o, prefetchMargin: 128 }).addTo(m), m);
    expect(base.max!.x - base.min!.x).toBeCloseTo(200);
    expect(padded.min!.x).toBeCloseTo(base.min!.x - 64);
    expect(padded.max!.y).toBeCloseTo(base.max!.y + 64);
  });

  it('actually creates the extra tiles around the viewport', () => {
    const m = setup(14);
    const count = (layer: L.TileLayer) => tilesOf(layer).length;
    const stock = L.tileLayer(TILE_URL).addTo(m);
    const prefetch = new PrefetchTileLayer(TILE_URL, { prefetchMargin: 256 }).addTo(m);
    // 400×800 view of 256 px tiles; one extra tile ring on each side.
    expect(count(prefetch)).toBeGreaterThan(count(stock));
    expect(count(prefetch)).toBeLessThanOrEqual((Math.ceil(400 / 256) + 3) * (Math.ceil(800 / 256) + 3));
  });

  it('without a queue, tiles request their image straight away (stock Leaflet)', () => {
    const m = setup(14);
    const layer = new PrefetchTileLayer(TILE_URL).addTo(m);
    expect(tilesOf(layer).length).toBeGreaterThan(0);
    expect(requested(layer)).toHaveLength(tilesOf(layer).length);
  });

  describe('with the shared download queue', () => {
    function layers(m: L.Map, { limit = 4, obscured = 0 } = {}) {
      const scheduler = new TileScheduler({ minInFlight: limit, maxInFlight: limit, cached: new Set() });
      const obscuredBottom = () => obscured;
      const underlay = new PrefetchTileLayer(TILE_URL, { scheduler, lowRes: true, prefetchMargin: 128, obscuredBottom }).addTo(m);
      const crisp = new PrefetchTileLayer(TILE_URL, { scheduler, obscuredBottom }).addTo(m);
      return { scheduler, underlay, crisp };
    }
    const rankOf = (layer: PrefetchTileLayer, t: Tile) => layer.tileRank(t.el)!;
    const tierOf = (layer: PrefetchTileLayer, t: Tile) => Math.floor(rankOf(layer, t) / RANK_TIER);

    it('creates every tile at once but downloads only `limit` of them, visible low-res first', async () => {
      const m = setup(14);
      const { scheduler, underlay, crisp } = layers(m, { limit: 4 });
      expect(tilesOf(underlay).length + tilesOf(crisp).length).toBeGreaterThan(8);
      expect(requested(underlay).length + requested(crisp).length).toBe(0); // ranked together, after both layers added theirs
      await microtasks();
      expect(scheduler.active).toBe(4);
      expect(requested(crisp)).toHaveLength(0);
      const first = requested(underlay);
      expect(first).toHaveLength(4);
      for (const t of first) expect(tierOf(underlay, t)).toBe(0);
      // Nearest the centre first.
      const maxStarted = Math.max(...first.map((t) => rankOf(underlay, t)));
      const visibleWaiting = tilesOf(underlay).filter((t) => !t.el.getAttribute('src') && tierOf(underlay, t) === 0);
      for (const t of visibleWaiting) expect(rankOf(underlay, t)).toBeGreaterThanOrEqual(maxStarted);
    });

    it('ranks: visible low-res < visible crisp < under the sheet < prefetch ring', () => {
      const m = setup(14);
      const { underlay, crisp } = layers(m, { obscured: 300 });
      const tiers = (layer: PrefetchTileLayer) => new Set(tilesOf(layer).map((t) => tierOf(layer, t)));
      expect(tiers(underlay)).toEqual(new Set([0, OBSCURED_TIER, PREFETCH_TIER]));
      expect(tiers(crisp)).toEqual(new Set([1, OBSCURED_TIER + 1])); // no prefetch ring on the crisp layer
      // Under the sheet = the bottom rows of the view.
      const bottomRow = Math.max(...tilesOf(crisp).map((t) => t.coords.y));
      for (const t of tilesOf(crisp).filter((c) => c.coords.y === bottomRow)) expect(tierOf(crisp, t)).toBe(OBSCURED_TIER + 1);
    });

    it('without a sheet, the whole view is on screen', () => {
      const m = setup(14);
      const { crisp } = layers(m, { obscured: 0 });
      expect(new Set(tilesOf(crisp).map((t) => tierOf(crisp, t)))).toEqual(new Set([1]));
    });

    it('each freed slot goes to the best-ranked waiting tile, then crisp tiles follow', async () => {
      const m = setup(14);
      const { scheduler, underlay, crisp } = layers(m, { limit: 4 });
      await microtasks();
      // Load everything that was started, round after round.
      for (let round = 0; round < 20 && scheduler.queued + scheduler.active > 0; round++) {
        for (const t of [...requested(underlay), ...requested(crisp)]) {
          if (!t.el.dataset.done) {
            t.el.dataset.done = '1';
            t.el.dispatchEvent(new Event('load'));
          }
        }
        await microtasks();
      }
      expect(scheduler.queued).toBe(0);
      expect(requested(crisp)).toHaveLength(tilesOf(crisp).length);
      expect(requested(underlay)).toHaveLength(tilesOf(underlay).length);
    });

    it('drops queued tiles the map moved away from, without downloading them', async () => {
      const m = setup(14);
      const { scheduler, underlay, crisp } = layers(m, { limit: 2 });
      await microtasks();
      const queued = [underlay, crisp].flatMap((layer) => tilesOf(layer).filter((t) => !t.el.getAttribute('src')).map((t) => ({ layer, img: t.el })));
      // Panned less than a screen at a time: no view reset, and keepBuffer keeps the old tiles
      // "current", so Leaflet itself would neither prune nor cancel them.
      m.panBy([390, 0], { animate: false });
      m.panBy([390, 0], { animate: false });
      const left = queued.filter(({ layer, img }) => layer.tileRank(img) === null);
      const kept = queued.filter(({ layer, img }) => layer.tileRank(img) !== null);
      expect(left.length).toBeGreaterThan(0);
      expect(left.every(({ layer, img }) => tilesOf(layer).some((t) => t.el === img))).toBe(true);

      // A slot frees up: the queue re-ranks and drops what is no longer wanted.
      scheduler.cancel(requested(underlay)[0]!.el);
      await microtasks();
      for (const { layer, img } of left) {
        expect([null, L.Util.emptyImageUrl]).toContain(img.getAttribute('src')); // never downloaded
        expect(tilesOf(layer).some((t) => t.el === img)).toBe(false); // removed: Leaflet recreates it if the map comes back
      }
      for (const { layer, img } of kept) expect(tilesOf(layer).some((t) => t.el === img)).toBe(true);
      expect(scheduler.active).toBeLessThanOrEqual(2);
    });

    it('removing the layer cancels its queued and in-flight downloads', async () => {
      const m = setup(14);
      const { scheduler, underlay, crisp } = layers(m, { limit: 4 });
      await microtasks();
      expect(scheduler.active).toBe(4);
      m.removeLayer(underlay);
      m.removeLayer(crisp);
      expect(scheduler.active).toBe(0);
      expect(scheduler.queued).toBe(0);
    });

    describe('fade', () => {
      beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] }));
      afterEach(() => vi.useRealTimers());

      async function oneTile(loadAfterMs: number) {
        const m = setup(14);
        (m as unknown as { _fadeAnimated: boolean })._fadeAnimated = true; // jsdom has no CSS 3D: force Leaflet's fade
        const scheduler = new TileScheduler({ minInFlight: 50, maxInFlight: 50, cached: new Set() });
        const layer = new PrefetchTileLayer(TILE_URL, { scheduler }).addTo(m);
        await microtasks();
        vi.advanceTimersByTime(loadAfterMs);
        const tile = requested(layer)[0]!;
        tile.el.dispatchEvent(new Event('load'));
        return tile;
      }

      it('a tile from the network fades in (Leaflet default)', async () => {
        const tile = await oneTile(300);
        expect(tile.el.style.opacity).toBe('0');
        expect(Date.now() - tile.loaded!).toBeLessThan(200);
      });

      it('a tile answered by a cache shows at once, so a revisited area appears whole', async () => {
        const tile = await oneTile(10);
        expect(tile.el.style.opacity).toBe('1');
        expect(Date.now() - tile.loaded!).toBeGreaterThanOrEqual(200); // Leaflet's next frame marks it active
      });
    });
  });
});

describe('TileScheduler', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => vi.useRealTimers());

  function req(url: string, rank: number | null | (() => number | null) = 0) {
    const img = document.createElement('img');
    const r: TileRequest & { dropped: boolean } = {
      img,
      url,
      dropped: false,
      rank: typeof rank === 'function' ? rank : () => rank,
      drop: () => {
        r.dropped = true;
      },
    };
    return r;
  }
  const started = (rs: TileRequest[]) => rs.filter((r) => r.img.getAttribute('src') === r.url);
  const load = (r: TileRequest) => r.img.dispatchEvent(new Event('load'));

  it('keeps at most `limit` downloads in flight and starts the lowest rank first', async () => {
    const s = new TileScheduler({ minInFlight: 2, maxInFlight: 2, cached: new Set() });
    const rs = [req('a', 30), req('b', 10), req('c', 20), req('d', 5)];
    rs.forEach((r) => s.request(r));
    await microtasks();
    expect(started(rs).map((r) => r.url)).toEqual(['b', 'd']);
    load(rs[3]!);
    await microtasks();
    expect(started(rs).map((r) => r.url).sort()).toEqual(['b', 'c', 'd']);
    expect(s.active).toBe(2);
  });

  it('ranks again whenever a slot frees up (the map moved meanwhile)', async () => {
    const s = new TileScheduler({ minInFlight: 1, maxInFlight: 1, cached: new Set() });
    let bRank = 50;
    const rs = [req('a', 0), req('b', () => bRank), req('c', 40)];
    rs.forEach((r) => s.request(r));
    await microtasks();
    bRank = 1;
    load(rs[0]!);
    await microtasks();
    expect(started(rs).map((r) => r.url)).toEqual(['a', 'b']);
  });

  it('off-screen tiles hold at most half of the slots', async () => {
    const s = new TileScheduler({ minInFlight: 4, maxInFlight: 4, cached: new Set() });
    const prefetch = [1, 2, 3, 4].map((i) => req(`p${i}`, PREFETCH_TIER * RANK_TIER + i));
    prefetch.forEach((r) => s.request(r));
    await microtasks();
    expect(started(prefetch)).toHaveLength(2);
    const visible = req('v', 0);
    s.request(visible);
    await microtasks();
    expect(started([visible])).toHaveLength(1);
  });

  it('drops tiles that are no longer wanted', async () => {
    const s = new TileScheduler({ minInFlight: 4, maxInFlight: 4, cached: new Set() });
    const gone = req('gone', null);
    const kept = req('kept', 3);
    s.request(gone);
    s.request(kept);
    await microtasks();
    expect(gone.dropped).toBe(true);
    expect(gone.img.getAttribute('src')).toBeNull();
    expect(started([kept])).toHaveLength(1);
    expect(s.queued).toBe(0);
  });

  it('cancel: a queued tile never starts, an in-flight one gives its slot back', async () => {
    const s = new TileScheduler({ minInFlight: 1, maxInFlight: 1, cached: new Set() });
    const [a, b, c] = [req('a', 0), req('b', 1), req('c', 2)];
    [a, b, c].forEach((r) => s.request(r));
    await microtasks();
    s.cancel(b.img);
    s.cancel(a.img);
    await microtasks();
    expect(started([a, b, c]).map((r) => r.url)).toEqual(['a', 'c']);
  });

  it("Leaflet's abort (empty image swapped in) frees the slot and caches nothing", async () => {
    const cached = new Set<string>();
    const s = new TileScheduler({ minInFlight: 1, maxInFlight: 1, cached });
    const [a, b] = [req('a', 0), req('b', 1)];
    s.request(a);
    s.request(b);
    await microtasks();
    a.img.src = L.Util.emptyImageUrl;
    load(a);
    await microtasks();
    expect(started([b])).toHaveLength(1);
    expect(cached.has('a')).toBe(false);
  });

  it('tiles loaded earlier skip the queue and take no slot', async () => {
    const cached = new Set<string>();
    const s = new TileScheduler({ minInFlight: 1, maxInFlight: 1, cached });
    const first = req('tile-1', 0);
    s.request(first);
    await microtasks();
    load(first);
    expect(cached.has('tile-1')).toBe(true);

    const busy = req('tile-2', 0);
    s.request(busy);
    await microtasks();
    const again = req('tile-1', 0);
    s.request(again); // e.g. the map tab opened again
    expect(again.img.getAttribute('src')).toBe('tile-1'); // synchronously, while the only slot is busy
    expect(s.active).toBe(1);
  });

  it('a stalled download gives its slot back', async () => {
    const s = new TileScheduler({ minInFlight: 1, maxInFlight: 1, stallMs: 5000, cached: new Set() });
    const [a, b] = [req('a', 0), req('b', 1)];
    s.request(a);
    s.request(b);
    await microtasks();
    vi.advanceTimersByTime(5000);
    await microtasks();
    expect(started([b])).toHaveLength(1);
  });

  describe('adaptive limit', () => {
    async function burst(s: TileScheduler, n: number) {
      const rs = Array.from({ length: n }, (_, i) => req(`u${Math.random()}-${i}`, i));
      rs.forEach((r) => s.request(r));
      await microtasks();
      return rs;
    }
    /** Loads the oldest in-flight tile after `ms`. */
    async function loadNext(rs: TileRequest[], ms: number) {
      vi.advanceTimersByTime(ms);
      const r = rs.find((x) => x.img.getAttribute('src') === x.url && !x.img.dataset.done)!;
      r.img.dataset.done = '1';
      load(r);
      await microtasks();
    }

    it('starts low, grows by one per fast tile while others wait, up to the max', async () => {
      const s = new TileScheduler({ cached: new Set() });
      expect(s.limit).toBe(MIN_TILES_IN_FLIGHT);
      const rs = await burst(s, 60);
      expect(s.active).toBe(MIN_TILES_IN_FLIGHT);
      await loadNext(rs, FAST_TILE_MS - 100);
      expect(s.limit).toBe(MIN_TILES_IN_FLIGHT + 1);
      expect(s.active).toBe(MIN_TILES_IN_FLIGHT + 1);
      for (let i = 0; i < 30; i++) await loadNext(rs, 10);
      expect(s.limit).toBe(MAX_TILES_IN_FLIGHT);
      expect(s.active).toBe(MAX_TILES_IN_FLIGHT);
    });

    it('holds between the fast and slow thresholds, and drops by a quarter on a slow tile', async () => {
      const s = new TileScheduler({ minInFlight: 4, maxInFlight: 16, cached: new Set() });
      const rs = await burst(s, 60);
      for (let i = 0; i < 12; i++) await loadNext(rs, 1);
      expect(s.limit).toBe(16);
      await loadNext(rs, (FAST_TILE_MS + SLOW_TILE_MS) / 2);
      expect(s.limit).toBe(16);
      await loadNext(rs, SLOW_TILE_MS);
      expect(s.limit).toBe(12);
      for (let i = 0; i < 5; i++) await loadNext(rs, SLOW_TILE_MS);
      expect(s.limit).toBe(4); // never below the minimum
    });

    it('a fast tile with nothing waiting is no evidence: the limit stays', async () => {
      const s = new TileScheduler({ minInFlight: 2, maxInFlight: 8, cached: new Set() });
      const rs = await burst(s, 2);
      await loadNext(rs, 1);
      expect(s.limit).toBe(2);
    });

    it('halves once everything is loaded, so the next burst starts cautious', async () => {
      const s = new TileScheduler({ minInFlight: 2, maxInFlight: 16, cached: new Set() });
      const rs = await burst(s, 20);
      for (let i = 0; i < 20; i++) await loadNext(rs, 1);
      expect(s.active + s.queued).toBe(0);
      expect(s.limit).toBeLessThanOrEqual(8);
      expect(s.limit).toBeGreaterThanOrEqual(2);
    });
  });
});
