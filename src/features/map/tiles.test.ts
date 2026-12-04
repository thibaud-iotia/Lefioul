import L from 'leaflet';
import { afterEach, describe, expect, it } from 'vitest';
import { ATTRIBUTION, createBaseLayers, PrefetchTileLayer, TILE_URL, UNDERLAY_PREFETCH_PX } from './tiles';

type Internals = { _getTiledPixelBounds(center: L.LatLng): L.Bounds };
const tiledBounds = (layer: L.TileLayer, map: L.Map) => (layer as unknown as Internals)._getTiledPixelBounds(map.getCenter());

describe('createBaseLayers', () => {
  it('interactive map on a retina screen: low-res underlay below the crisp retina layer', () => {
    const layers = createBaseLayers({ interactive: true, retina: true });
    expect(layers).toHaveLength(2);
    const [underlay, crisp] = layers as [L.TileLayer, L.TileLayer];

    expect(underlay.options).toMatchObject({ className: 'tiles-underlay', zIndex: 1, prefetchMargin: UNDERLAY_PREFETCH_PX, maxZoom: 18 });
    expect(underlay.options.detectRetina).toBeFalsy();
    expect(underlay.options.attribution).toBeFalsy(); // credited once, by the crisp layer

    expect(crisp.options).toMatchObject({ className: 'tiles-crisp', zIndex: 2, detectRetina: true, attribution: ATTRIBUTION });
    expect((crisp.options as { prefetchMargin?: number }).prefetchMargin).toBeFalsy();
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
    const opts = { maxNativeZoom: 13 };
    const base = tiledBounds(L.tileLayer(TILE_URL, opts).addTo(m), m);
    const padded = tiledBounds(new PrefetchTileLayer(TILE_URL, { ...opts, prefetchMargin: 128 }).addTo(m), m);
    expect(base.max!.x - base.min!.x).toBeCloseTo(200);
    expect(padded.min!.x).toBeCloseTo(base.min!.x - 64);
    expect(padded.max!.y).toBeCloseTo(base.max!.y + 64);
  });

  it('actually creates the extra tiles around the viewport', () => {
    const m = setup(14);
    const count = (layer: L.TileLayer) => Object.keys((layer as unknown as { _tiles: object })._tiles).length;
    const stock = L.tileLayer(TILE_URL).addTo(m);
    const prefetch = new PrefetchTileLayer(TILE_URL, { prefetchMargin: 256 }).addTo(m);
    // 400×800 view of 256 px tiles; one extra tile ring on each side.
    expect(count(prefetch)).toBeGreaterThan(count(stock));
    expect(count(prefetch)).toBeLessThanOrEqual((Math.ceil(400 / 256) + 3) * (Math.ceil(800 / 256) + 3));
  });
});
