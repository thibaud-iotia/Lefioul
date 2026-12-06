import L from 'leaflet';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBaseLayers, PrefetchTileLayer, TILE_URL, TileScheduler } from './tiles';
import { MAP_TAB_ZOOM, SHEET_INSET } from './mapView';
import { FakeTileNetwork } from '../../test/fakeTileNetwork';
import { FAST_LINK_BASE_MS, FAST_LINK_MS_PER_TILE, planMapTiles, preloadMapTiles, type ConnectionInfo, type TilePlan } from './tilePreload';

type Tile = { el: HTMLImageElement; coords: L.Coords; current: boolean };
const tilesOf = (layer: L.TileLayer) => Object.values((layer as unknown as { _tiles: Record<string, Tile> })._tiles);
const zoomOf = (url: string) => Number(new URL(url).searchParams.get('TILEMATRIX'));

async function microtasks() {
  for (let i = 0; i < 10; i++) await Promise.resolve();
}

describe('planMapTiles: the tiles the map tab requests when it opens', () => {
  let map: L.Map | undefined;
  const retina = L.Browser.retina;
  afterEach(() => {
    map?.remove();
    map = undefined;
    (L.Browser as { retina: boolean }).retina = retina;
  });

  /** The map tab as LeafletMap sets it up: setView, then panBy half the sheet; then its tile layers. */
  function mapTab(center: { lat: number; lon: number }, width: number, height: number) {
    const el = document.createElement('div');
    document.body.appendChild(el);
    map = L.map(el, { zoomAnimation: false, fadeAnimation: false });
    map.getSize = () => L.point(width, height); // jsdom has no layout
    map.setView([center.lat, center.lon], MAP_TAB_ZOOM);
    map.panBy([0, SHEET_INSET / 2], { animate: false });
    // The underlay's grid without its prefetch ring, and the production crisp layer (retina forced).
    const lowRes = new PrefetchTileLayer(TILE_URL, { maxZoom: 18 }).addTo(map);
    (L.Browser as { retina: boolean }).retina = true;
    const [crisp] = createBaseLayers({ interactive: false });
    crisp!.addTo(map);
    const urls = (layer: L.TileLayer) => tilesOf(layer).filter((t) => t.current).map((t) => t.el.getAttribute('src')!).sort();
    return { lowRes: urls(lowRes), crisp: urls(crisp!) };
  }

  it.each([
    ['Lyon, iPhone 16 (393 × 852, tab bar 83)', { lat: 45.764, lon: 4.8357 }, 393, 769],
    ['Paris, iPhone SE (375 × 667, tab bar 58)', { lat: 48.8566, lon: 2.3522 }, 375, 609],
    ['Marseille, odd sizes', { lat: 43.2965, lon: 5.3698 }, 411, 777],
    ['Brest, tablet', { lat: 48.3904, lon: -4.4861 }, 820, 1122],
  ])('%s: same tiles as Leaflet', (_, center, width, height) => {
    const leaflet = mapTab(center, width, height);
    const plan = planMapTiles({ center, width, height, retina: true });
    expect([...plan.lowRes].sort()).toEqual(leaflet.lowRes);
    expect([...plan.crisp].sort()).toEqual(leaflet.crisp);
    expect(plan.lowRes.length).toBeGreaterThan(0);
  });

  it('a phone screen: under a dozen low-res tiles at the map zoom, 4× as many crisp ones at zoom + 1', () => {
    const plan = planMapTiles({ center: { lat: 45.764, lon: 4.8357 }, width: 393, height: 769, retina: true });
    expect(plan.lowRes.length).toBeGreaterThanOrEqual(6); // 8 here: 2-3 columns × 4 rows of 256 px
    expect(plan.lowRes.length).toBeLessThanOrEqual(12);
    expect(plan.crisp.length).toBeGreaterThan(plan.lowRes.length * 2);
    expect(new Set(plan.lowRes.map(zoomOf))).toEqual(new Set([MAP_TAB_ZOOM]));
    expect(new Set(plan.crisp.map(zoomOf))).toEqual(new Set([MAP_TAB_ZOOM + 1]));
    expect(new Set(plan.crisp).size).toBe(plan.crisp.length);
  });

  it('nearest the user first: the first tile holds their position', () => {
    const center = { lat: 45.764, lon: 4.8357 };
    const plan = planMapTiles({ center, width: 393, height: 769, retina: true });
    const p = L.CRS.EPSG3857.latLngToPoint(L.latLng(center.lat, center.lon), MAP_TAB_ZOOM);
    const col = (url: string) => Number(new URL(url).searchParams.get('TILECOL'));
    const row = (url: string) => Number(new URL(url).searchParams.get('TILEROW'));
    expect([col(plan.lowRes[0]!), row(plan.lowRes[0]!)]).toEqual([Math.floor(p.x / 256), Math.floor(p.y / 256)]);
    expect([col(plan.crisp[0]!), row(plan.crisp[0]!)]).toEqual([Math.floor(p.x / 128), Math.floor(p.y / 128)]);
  });

  it('1× screen: the low-res grid is the whole map, no crisp layer', () => {
    const plan = planMapTiles({ center: { lat: 45.764, lon: 4.8357 }, width: 393, height: 769, retina: false });
    expect(plan.lowRes.length).toBeGreaterThan(0);
    expect(plan.crisp).toEqual([]);
  });

  it('no size yet (hidden document): nothing to load', () => {
    expect(planMapTiles({ center: { lat: 45.764, lon: 4.8357 }, width: 0, height: 0, retina: true })).toEqual({ lowRes: [], crisp: [] });
  });
});

describe('preloadMapTiles', () => {
  beforeEach(() => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
  afterEach(() => vi.useRealTimers());

  const PLAN: TilePlan = {
    lowRes: Array.from({ length: 12 }, (_, i) => `https://tiles.test/low/${i}`),
    crisp: Array.from({ length: 40 }, (_, i) => `https://tiles.test/crisp/${i}`),
  };

  /** Preload with a recording image factory, a fake network and a fixed 6-slot queue. */
  function start(connection?: ConnectionInfo, { plan = PLAN, cached = new Set<string>() } = {}) {
    const images: HTMLImageElement[] = [];
    const net = new FakeTileNetwork();
    const scheduler = new TileScheduler({ minInFlight: 6, maxInFlight: 6, cached, fetchTile: net.fetch });
    const createImage = () => {
      const img = document.createElement('img');
      images.push(img);
      return img;
    };
    const preload = preloadMapTiles(plan, { connection, scheduler, createImage });
    let outcome: string | undefined;
    void preload.done.then((o) => (outcome = o));
    /** Images given something to show (downloaded bytes, or a cached URL) that haven't loaded yet. */
    const showing = () => images.filter((i) => i.getAttribute('src') && !i.dataset.done);
    /** URLs downloaded, in request order. */
    const requested = () => net.urls;
    /** Answers every download in flight after `ms`, round after round, until nothing is left. */
    async function serve(ms: number) {
      await microtasks();
      for (let round = 0; round < 50 && (net.pending.length || showing().length); round++) {
        vi.advanceTimersByTime(ms);
        for (const d of net.pending) d.answer();
        await microtasks();
        for (const img of showing()) {
          img.dataset.done = '1';
          img.dispatchEvent(new Event('load'));
        }
        await microtasks();
      }
    }
    return { preload, images, net, scheduler, serve, requested, outcome: () => outcome };
  }

  it('low-res tiles first, nearest first; on a fast link the crisp tiles follow', async () => {
    const run = start();
    await microtasks();
    expect(run.requested()).toEqual(PLAN.lowRes.slice(0, 6)); // plan order, 6 slots
    await run.serve(150); // 2 rounds of 150 ms for 12 tiles: well within the budget
    expect(run.outcome()).toBe('complete');
    expect(run.requested().sort()).toEqual([...PLAN.lowRes, ...PLAN.crisp].sort());
    // No crisp download before every low-res tile was in.
    const order = run.requested();
    expect(Math.max(...PLAN.lowRes.map((u) => order.indexOf(u)))).toBeLessThan(Math.min(...PLAN.crisp.map((u) => order.indexOf(u))));
  });

  it('on a slow link, the low-res layer only', async () => {
    const run = start();
    // 12 tiles over 2 rounds: slower than the budget for 12 network tiles.
    const perRound = (FAST_LINK_BASE_MS + 12 * FAST_LINK_MS_PER_TILE) / 2 + 50;
    await run.serve(perRound);
    expect(run.outcome()).toBe('low-res');
    expect(run.requested().sort()).toEqual([...PLAN.lowRes].sort());
  });

  it('tiles already cached cost nothing and count as fast', async () => {
    const run = start(undefined, { cached: new Set(PLAN.lowRes) });
    await run.serve(150);
    expect(run.outcome()).toBe('complete');
  });

  it.each([
    ['Data Saver', { saveData: true, effectiveType: '4g' }],
    ['2G', { effectiveType: '2g' }],
    ['slow 2G', { effectiveType: 'slow-2g' }],
  ])('%s: nothing downloaded', async (_, connection) => {
    const run = start(connection);
    await run.serve(10);
    expect(run.outcome()).toBe('skipped');
    expect(run.images).toHaveLength(0);
  });

  it('3G: the low-res layer only, however fast it came', async () => {
    const run = start({ effectiveType: '3g' });
    await run.serve(10);
    expect(run.outcome()).toBe('low-res');
    expect(run.requested().sort()).toEqual([...PLAN.lowRes].sort());
  });

  it('1× screen: the low-res grid is the whole map', async () => {
    const run = start(undefined, { plan: { lowRes: PLAN.lowRes, crisp: [] } });
    await run.serve(1000);
    expect(run.outcome()).toBe('complete');
  });

  it('cancel (the user left home): queued tiles are never downloaded, the crisp phase never starts', async () => {
    const run = start();
    await microtasks();
    expect(run.requested()).toHaveLength(6);
    run.preload.cancel();
    expect(run.net.aborted).toHaveLength(0); // those in flight finish into the cache, for the map tab
    await run.serve(100);
    expect(run.outcome()).toBe('cancelled');
    expect(run.requested()).toHaveLength(6);
    expect(run.scheduler.queued).toBe(0);
    expect(run.scheduler.active).toBe(0);
  });

  it('loaded tiles join the set the map queue checks, so the map shows them without queuing', async () => {
    const cached = new Set<string>();
    const run = start(undefined, { cached });
    await run.serve(100);
    for (const url of [...PLAN.lowRes, ...PLAN.crisp]) expect(cached.has(url)).toBe(true);
  });

  it('a failed tile does not hold the preload back', async () => {
    const run = start(undefined, { plan: { lowRes: PLAN.lowRes.slice(0, 2), crisp: PLAN.crisp.slice(0, 2) } });
    await microtasks();
    run.net.downloads[0]!.fail();
    await run.serve(100);
    expect(run.outcome()).toBe('complete');
  });
});
