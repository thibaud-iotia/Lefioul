import L from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ATTRIBUTION,
  createBaseLayers,
  FAST_TILE_MS,
  MAX_TILES_IN_FLIGHT,
  MIN_TILES_IN_FLIGHT,
  OBSCURED_TIER,
  PINCH_SETTLE_MS,
  PREFETCH_TIER,
  PrefetchTileLayer,
  RANK_TIER,
  SLOW_TILE_MS,
  TILE_URL,
  fetchTile,
  TileScheduler,
  UNDERLAY_PREFETCH_PX,
  type PrefetchTileLayerOptions,
  type TileRequest,
  type TileSchedulerOptions,
} from './tiles';
import { FakeTileNetwork } from '../../test/fakeTileNetwork';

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
    let net: FakeTileNetwork;
    beforeEach(() => (net = new FakeTileNetwork()));
    /** Tiles whose download went out (still running or done). */
    const fetched = (layer: L.TileLayer) => tilesOf(layer).filter((t) => opts(layer).scheduler!.startedAt(t.el) !== undefined);
    /** Every running download arrives, then each image shows it. */
    async function answerAll() {
      for (const d of net.pending) d.answer();
      await microtasks();
      for (const img of document.querySelectorAll<HTMLImageElement>('img.leaflet-tile')) {
        if (img.getAttribute('src')?.startsWith('blob:') && !img.dataset.done) {
          img.dataset.done = '1';
          img.dispatchEvent(new Event('load'));
        }
      }
      await microtasks();
    }

    function layers(m: L.Map, { limit = 4, obscured = 0 } = {}) {
      const scheduler = new TileScheduler({ minInFlight: limit, maxInFlight: limit, cached: new Set(), fetchTile: net.fetch });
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
      expect(net.urls).toHaveLength(0); // ranked together, after both layers added theirs
      await microtasks();
      expect(scheduler.active).toBe(4);
      expect(fetched(crisp)).toHaveLength(0);
      const first = fetched(underlay);
      expect(first).toHaveLength(4);
      for (const t of first) expect(tierOf(underlay, t)).toBe(0);
      // Nearest the centre first.
      const maxStarted = Math.max(...first.map((t) => rankOf(underlay, t)));
      const visibleWaiting = tilesOf(underlay).filter((t) => !first.includes(t) && tierOf(underlay, t) === 0);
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
      for (let round = 0; round < 20 && scheduler.queued + scheduler.active > 0; round++) await answerAll();
      expect(scheduler.queued).toBe(0);
      expect(fetched(crisp)).toHaveLength(tilesOf(crisp).length);
      expect(fetched(underlay)).toHaveLength(tilesOf(underlay).length);
      for (const t of [...tilesOf(underlay), ...tilesOf(crisp)]) expect(t.el.classList).toContain('leaflet-tile-loaded');
    });

    it('drops queued tiles the map moved away from, without downloading them', async () => {
      const m = setup(14);
      const { scheduler, underlay, crisp } = layers(m, { limit: 2 });
      await microtasks();
      const queued = [underlay, crisp].flatMap((layer) =>
        tilesOf(layer)
          .filter((t) => !scheduler.downloading(t.el))
          .map((t) => ({ layer, img: t.el })),
      );
      // Panned less than a screen at a time: no view reset, and keepBuffer keeps the old tiles
      // "current", so Leaflet itself would neither prune nor cancel them.
      m.panBy([390, 0], { animate: false });
      m.panBy([390, 0], { animate: false });
      const left = queued.filter(({ layer, img }) => layer.tileRank(img) === null);
      const kept = queued.filter(({ layer, img }) => layer.tileRank(img) !== null);
      expect(left.length).toBeGreaterThan(0);
      expect(left.every(({ layer, img }) => tilesOf(layer).some((t) => t.el === img))).toBe(true);

      // A slot frees up: the queue re-ranks and drops what is no longer wanted.
      scheduler.cancel(fetched(underlay)[0]!.el);
      await microtasks();
      for (const { layer, img } of left) {
        expect(scheduler.startedAt(img)).toBeUndefined(); // never downloaded
        expect(tilesOf(layer).some((t) => t.el === img)).toBe(false); // removed: Leaflet recreates it if the map comes back
      }
      for (const { layer, img } of kept) expect(tilesOf(layer).some((t) => t.el === img)).toBe(true);
      expect(scheduler.active).toBeLessThanOrEqual(2);
    });

    describe('fast pinch out', () => {
      const zoomOf = (url: string) => Number(new URL(url).searchParams.get('TILEMATRIX'));
      /** One step of a pinch, as Leaflet's TouchZoom handler moves the map. */
      const pinch = (m: L.Map, zoom: number) =>
        (m as unknown as { _move(c: L.LatLng, z: number, data: object): void })._move(m.getCenter(), zoom, { pinch: true });

      it('each level the map leaves stops downloading at once, and leaves no unloaded tile behind', async () => {
        const m = setup(14);
        const { scheduler, underlay, crisp } = layers(m, { limit: 4 });
        await microtasks();
        const atZoom14 = [...net.pending];
        expect(atZoom14).toHaveLength(4);

        pinch(m, 13.4); // tile zoom 13
        pinch(m, 12.4); // tile zoom 12, same frame
        // Stopped at once, not when an <img> notices: WebKit would finish these transfers.
        expect(atZoom14.every((d) => d.signal.aborted)).toBe(true);
        scheduler.resume(); // the pinch ends there (see below)
        await microtasks();
        expect(net.urls.map(zoomOf).filter((z) => z === 13)).toEqual([]);
        expect(new Set(net.pending.map((d) => zoomOf(d.url)))).toEqual(new Set([12]));
        expect(scheduler.active).toBe(4);
        // No unloaded tile of another level lingers (it would hold back Leaflet's `load` and prune).
        for (const layer of [underlay, crisp]) for (const t of tilesOf(layer)) if (t.loaded === undefined) expect(t.coords.z).toBe(12);
      });

      describe('downloads wait until the pinch holds a level', () => {
        beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
        afterEach(() => vi.useRealTimers());
        const at = (zoom: number) => net.pending.filter((d) => zoomOf(d.url) === zoom);

        it('fingers held still on a level: its tiles start downloading after PINCH_SETTLE_MS', async () => {
          const m = setup(14);
          const { scheduler } = layers(m, { limit: 4 });
          await microtasks();
          pinch(m, 13.4);
          await microtasks();
          expect(scheduler.held).toBe(true);
          expect(at(13)).toHaveLength(0);
          vi.advanceTimersByTime(PINCH_SETTLE_MS);
          await microtasks();
          expect(at(13)).toHaveLength(4);
        });

        it('fingers moving within a level: the edges it reveals wait too', async () => {
          const m = setup(14);
          const { underlay, crisp } = layers(m, { limit: 50 });
          await microtasks();
          for (const d of net.pending) d.answer();
          await microtasks();
          const before = net.urls.length;
          pinch(m, 13.8); // still tile zoom 14, wider view: new tiles at the edges
          vi.advanceTimersByTime(100);
          pinch(m, 13.6);
          await microtasks();
          expect(tilesOf(underlay).length + tilesOf(crisp).length).toBeGreaterThan(before);
          expect(net.urls).toHaveLength(before);
          vi.advanceTimersByTime(PINCH_SETTLE_MS);
          await microtasks();
          expect(net.urls.length).toBeGreaterThan(before);
        });

        it('each pinch step restarts the wait, so the levels a fast pinch crosses never download', async () => {
          const m = setup(14);
          layers(m, { limit: 4 });
          await microtasks();
          pinch(m, 13.4);
          vi.advanceTimersByTime(PINCH_SETTLE_MS - 50);
          pinch(m, 12.4);
          vi.advanceTimersByTime(PINCH_SETTLE_MS - 50);
          await microtasks();
          expect(net.urls.filter((u) => zoomOf(u) < 14)).toEqual([]);
          vi.advanceTimersByTime(50);
          await microtasks();
          expect(at(12)).toHaveLength(4);
          expect(net.urls.filter((u) => zoomOf(u) === 13)).toEqual([]);
        });

        it('the end of the pinch, on its final level, starts the downloads at once', async () => {
          const m = setup(14);
          const { scheduler } = layers(m, { limit: 4 });
          await microtasks();
          pinch(m, 12.6);
          m.setZoom(13); // touch end: Leaflet snaps the zoom (no zoom animation in jsdom)
          expect(scheduler.held).toBe(false);
          await microtasks();
          expect(at(13)).toHaveLength(4);
        });
      });

      it("the old level's loaded tiles stay, covering the map until the new level arrives", async () => {
        const m = setup(14);
        const { crisp } = layers(m, { limit: 50 });
        await microtasks();
        await answerAll();
        const loaded = tilesOf(crisp).filter((t) => t.loaded !== undefined);
        expect(loaded.length).toBeGreaterThan(0);
        pinch(m, 13.4);
        await microtasks();
        for (const t of loaded) expect(tilesOf(crisp)).toContain(t);
      });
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

      async function oneTile(loadAfterMs: number, decodeMs = 0) {
        const m = setup(14);
        (m as unknown as { _fadeAnimated: boolean })._fadeAnimated = true; // jsdom has no CSS 3D: force Leaflet's fade
        const scheduler = new TileScheduler({ minInFlight: 50, maxInFlight: 50, cached: new Set(), fetchTile: net.fetch });
        const layer = new PrefetchTileLayer(TILE_URL, { scheduler }).addTo(m);
        await microtasks();
        vi.advanceTimersByTime(loadAfterMs);
        const tile = fetched(layer)[0]!;
        net.find(layer.getTileUrl(tile.coords)).answer();
        await microtasks();
        vi.advanceTimersByTime(decodeMs);
        tile.el.dispatchEvent(new Event('load'));
        return tile;
      }

      it('a tile from the network fades in (Leaflet default)', async () => {
        const tile = await oneTile(300);
        expect(tile.el.style.opacity).toBe('0');
        expect(Date.now() - tile.loaded!).toBeLessThan(200);
      });

      it('a tile answered by a cache shows at once, so a revisited area appears whole', async () => {
        const tile = await oneTile(10, 80); // however long the image takes to decode
        expect(tile.el.style.opacity).toBe('1');
        expect(Date.now() - tile.loaded!).toBeGreaterThanOrEqual(200); // Leaflet's next frame marks it active
      });
    });
  });
});

describe('TileScheduler', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => vi.useRealTimers());

  let net: FakeTileNetwork;
  beforeEach(() => (net = new FakeTileNetwork()));
  const scheduler = (options: TileSchedulerOptions) => new TileScheduler({ cached: new Set(), fetchTile: net.fetch, ...options });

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
  /** Requests whose download went out (in `rs` order). */
  const started = (rs: TileRequest[]) => rs.filter((r) => net.urls.includes(r.url));
  /** The tile's bytes arrive. */
  async function load(r: TileRequest) {
    net.find(r.url).answer();
    await microtasks();
  }

  it('keeps at most `limit` downloads in flight and starts the lowest rank first', async () => {
    const s = scheduler({ minInFlight: 2, maxInFlight: 2 });
    const rs = [req('a', 30), req('b', 10), req('c', 20), req('d', 5)];
    rs.forEach((r) => s.request(r));
    await microtasks();
    expect(started(rs).map((r) => r.url)).toEqual(['b', 'd']);
    await load(rs[3]!);
    expect(started(rs).map((r) => r.url).sort()).toEqual(['b', 'c', 'd']);
    expect(s.active).toBe(2);
  });

  it('shows the downloaded bytes in the tile image', async () => {
    const s = scheduler({ minInFlight: 1, maxInFlight: 1 });
    const a = req('https://tiles.test/a');
    s.request(a);
    await microtasks();
    expect(a.img.getAttribute('src')).toBeNull(); // nothing to show until the bytes are in
    await load(a);
    expect(a.img.getAttribute('src')).toMatch(/^blob:/);
  });

  it('ranks again whenever a slot frees up (the map moved meanwhile)', async () => {
    const s = scheduler({ minInFlight: 1, maxInFlight: 1 });
    let bRank = 50;
    const rs = [req('a', 0), req('b', () => bRank), req('c', 40)];
    rs.forEach((r) => s.request(r));
    await microtasks();
    bRank = 1;
    await load(rs[0]!);
    expect(started(rs).map((r) => r.url)).toEqual(['a', 'b']);
  });

  it('off-screen tiles hold at most half of the slots', async () => {
    const s = scheduler({ minInFlight: 4, maxInFlight: 4 });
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
    const s = scheduler({ minInFlight: 4, maxInFlight: 4 });
    const gone = req('gone', null);
    const kept = req('kept', 3);
    s.request(gone);
    s.request(kept);
    await microtasks();
    expect(gone.dropped).toBe(true);
    expect(started([gone])).toHaveLength(0);
    expect(started([kept])).toHaveLength(1);
    expect(s.queued).toBe(0);
  });

  it('cancel: a queued tile never starts, an in-flight one gives its slot back', async () => {
    const s = scheduler({ minInFlight: 1, maxInFlight: 1 });
    const [a, b, c] = [req('a', 0), req('b', 1), req('c', 2)];
    [a, b, c].forEach((r) => s.request(r));
    await microtasks();
    s.cancel(b.img);
    s.cancel(a.img);
    await microtasks();
    expect(started([a, b, c]).map((r) => r.url)).toEqual(['a', 'c']);
  });

  it('cancel stops the transfer itself, so the link is free for the next tile (WebKit finishes an abandoned <img>)', async () => {
    const cached = new Set<string>();
    const s = scheduler({ minInFlight: 1, maxInFlight: 1, cached });
    const [a, b] = [req('a', 0), req('b', 1)];
    s.request(a);
    s.request(b);
    await microtasks();
    expect(s.downloading(a.img)).toBe(true);
    s.cancel(a.img);
    expect(net.aborted.map((d) => d.url)).toEqual(['a']);
    expect(s.downloading(a.img)).toBe(false);
    await microtasks();
    expect(started([b])).toHaveLength(1);
    expect(a.img.getAttribute('src')).toBeNull();
    expect(cached.has('a')).toBe(false);
    expect(s.active).toBe(1);
  });

  it('a failed download frees its slot and fails the image, as a broken <img> would', async () => {
    const s = scheduler({ minInFlight: 1, maxInFlight: 1 });
    const [a, b] = [req('a', 0), req('b', 1)];
    const failed = vi.fn();
    a.img.addEventListener('error', failed);
    s.request(a);
    s.request(b);
    await microtasks();
    net.find('a').fail();
    await microtasks();
    expect(failed).toHaveBeenCalledOnce();
    expect(started([b])).toHaveLength(1);
  });

  it('tiles loaded earlier skip the queue and take no slot', async () => {
    const cached = new Set<string>();
    const s = scheduler({ minInFlight: 1, maxInFlight: 1, cached });
    const first = req('tile-1', 0);
    s.request(first);
    await microtasks();
    await load(first);
    expect(cached.has('tile-1')).toBe(true);

    const busy = req('tile-2', 0);
    s.request(busy);
    await microtasks();
    const again = req('tile-1', 0);
    s.request(again); // e.g. the map tab opened again
    expect(again.img.getAttribute('src')).toBe('tile-1'); // synchronously, from the HTTP cache, while the only slot is busy
    expect(s.active).toBe(1);
    expect(net.urls.filter((u) => u === 'tile-1')).toHaveLength(1);
  });

  it('abortable: false, the image downloads its URL itself (one request shared with other <img> of that URL)', async () => {
    const cached = new Set<string>();
    const s = scheduler({ minInFlight: 1, maxInFlight: 1, cached, abortable: false });
    const [a, b] = [req('a', 0), req('b', 1)];
    s.request(a);
    s.request(b);
    await microtasks();
    expect(net.urls).toEqual([]);
    expect(a.img.getAttribute('src')).toBe('a');
    expect(b.img.getAttribute('src')).toBeNull(); // still queued: the only slot is a's
    expect(s.active).toBe(1);
    a.img.dispatchEvent(new Event('load'));
    await microtasks();
    expect(cached.has('a')).toBe(true);
    expect(b.img.getAttribute('src')).toBe('b');
    b.img.dispatchEvent(new Event('error'));
    await microtasks();
    expect(cached.has('b')).toBe(false);
    expect(s.active).toBe(0);
  });

  it('a stalled download gives its slot back but still shows its tile when it arrives', async () => {
    const s = scheduler({ minInFlight: 1, maxInFlight: 1, stallMs: 5000 });
    const [a, b] = [req('a', 0), req('b', 1)];
    s.request(a);
    s.request(b);
    await microtasks();
    vi.advanceTimersByTime(5000);
    await microtasks();
    expect(started([b])).toHaveLength(1);
    expect(s.downloading(a.img)).toBe(true); // not aborted: it may be about to arrive
    await load(a);
    expect(a.img.getAttribute('src')).toMatch(/^blob:/);
    expect(s.active).toBe(1); // b only
  });

  it('hold: no download starts until it ends, cached tiles still show', async () => {
    const s = scheduler({ minInFlight: 2, maxInFlight: 2, cached: new Set(['c']) });
    s.hold(150);
    const [a, c] = [req('a'), req('c')];
    s.request(a);
    s.request(c);
    await microtasks();
    expect(started([a])).toHaveLength(0);
    expect(c.img.getAttribute('src')).toBe('c');
    vi.advanceTimersByTime(149);
    await microtasks();
    expect(started([a])).toHaveLength(0);
    vi.advanceTimersByTime(1);
    await microtasks();
    expect(started([a])).toHaveLength(1);
    expect(s.held).toBe(false);
  });

  it('hold again: the wait restarts; resume: it ends at once', async () => {
    const s = scheduler({ minInFlight: 2, maxInFlight: 2 });
    const a = req('a');
    s.hold(150);
    s.request(a);
    vi.advanceTimersByTime(100);
    s.hold(150);
    vi.advanceTimersByTime(100);
    await microtasks();
    expect(started([a])).toHaveLength(0);
    s.resume();
    await microtasks();
    expect(started([a])).toHaveLength(1);
  });

  describe('adaptive limit', () => {
    async function burst(s: TileScheduler, n: number) {
      const rs = Array.from({ length: n }, (_, i) => req(`u${Math.random()}-${i}`, i));
      rs.forEach((r) => s.request(r));
      await microtasks();
      return rs;
    }
    /** Answers the oldest running download after `ms`. */
    async function loadNext(ms: number) {
      vi.advanceTimersByTime(ms);
      net.pending[0]!.answer();
      await microtasks();
    }

    it('starts low, grows by one per fast tile while others wait, up to the max', async () => {
      const s = scheduler({});
      expect(s.limit).toBe(MIN_TILES_IN_FLIGHT);
      await burst(s, 60);
      expect(s.active).toBe(MIN_TILES_IN_FLIGHT);
      await loadNext(FAST_TILE_MS - 100);
      expect(s.limit).toBe(MIN_TILES_IN_FLIGHT + 1);
      expect(s.active).toBe(MIN_TILES_IN_FLIGHT + 1);
      for (let i = 0; i < 30; i++) await loadNext(10);
      expect(s.limit).toBe(MAX_TILES_IN_FLIGHT);
      expect(s.active).toBe(MAX_TILES_IN_FLIGHT);
    });

    it('holds between the fast and slow thresholds, and drops by a quarter on a slow tile', async () => {
      const s = scheduler({ minInFlight: 4, maxInFlight: 16 });
      await burst(s, 60);
      for (let i = 0; i < 12; i++) await loadNext(1);
      expect(s.limit).toBe(16);
      await loadNext((FAST_TILE_MS + SLOW_TILE_MS) / 2);
      expect(s.limit).toBe(16);
      await loadNext(SLOW_TILE_MS);
      expect(s.limit).toBe(12);
      for (let i = 0; i < 5; i++) await loadNext(SLOW_TILE_MS);
      expect(s.limit).toBe(4); // never below the minimum
    });

    it('a fast tile with nothing waiting is no evidence: the limit stays', async () => {
      const s = scheduler({ minInFlight: 2, maxInFlight: 8 });
      await burst(s, 2);
      await loadNext(1);
      expect(s.limit).toBe(2);
    });

    it('halves once everything is loaded, so the next burst starts cautious', async () => {
      const s = scheduler({ minInFlight: 2, maxInFlight: 16 });
      await burst(s, 20);
      for (let i = 0; i < 20; i++) await loadNext(1);
      expect(s.active + s.queued).toBe(0);
      expect(s.limit).toBeLessThanOrEqual(8);
      expect(s.limit).toBeGreaterThanOrEqual(2);
    });
  });
});

describe('fetchTile', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fetches over CORS without credentials, abortable, and hands back the bytes', async () => {
    const fetch = vi.fn(async () => new Response('png', { status: 200 }));
    vi.stubGlobal('fetch', fetch);
    const signal = new AbortController().signal;
    const blob = await fetchTile('https://tiles.test/1', signal);
    expect(blob.size).toBe(3);
    expect(fetch).toHaveBeenCalledWith('https://tiles.test/1', { signal, mode: 'cors', credentials: 'same-origin' });
  });

  it('an HTTP error is a failed tile', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    await expect(fetchTile('https://tiles.test/1', new AbortController().signal)).rejects.toThrow(/404/);
  });
});
