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

export interface PrefetchTileLayerOptions extends L.TileLayerOptions {
  /** Extra CSS px loaded on every side of the viewport. */
  prefetchMargin?: number;
}

interface GridLayerInternals {
  _getTiledPixelBounds(center: L.LatLng): L.Bounds;
}

/**
 * TileLayer that also loads tiles within `prefetchMargin` CSS px around the viewport. Leaflet
 * loads only the visible grid; `keepBuffer` affects pruning, not loading. Tiles are still requested
 * nearest-first, so the visible ones go out before the ring.
 */
export class PrefetchTileLayer extends L.TileLayer {
  declare options: PrefetchTileLayerOptions;

  constructor(urlTemplate: string, options?: PrefetchTileLayerOptions) {
    super(urlTemplate, options);
  }

  _getTiledPixelBounds(center: L.LatLng): L.Bounds {
    const base = (L.TileLayer.prototype as unknown as GridLayerInternals)._getTiledPixelBounds.call(this, center);
    const margin = this.options.prefetchMargin ?? 0;
    const viewWidth = this._map.getSize().x;
    if (!margin || !viewWidth) return base;
    // `base` is in tile-zoom pixels; convert the CSS margin with the current zoom scale.
    const pad = margin * ((base.max!.x - base.min!.x) / viewWidth);
    return L.bounds(base.min!.subtract([pad, pad]), base.max!.add([pad, pad]));
  }
}

export interface BaseLayerConfig {
  /** Pannable map (map tab) vs static preview (home card, station page). */
  interactive: boolean;
  /** High-DPI screen: defaults to Leaflet's own detection, used by `detectRetina`. */
  retina?: boolean;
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
 * Both layers load *during* a pan (`updateWhenIdle: false`). Leaflet's mobile default waits for
 * the finger to lift, then fetches the whole screen at once.
 */
export function createBaseLayers({ interactive, retina = L.Browser.retina }: BaseLayerConfig): L.TileLayer[] {
  const common: PrefetchTileLayerOptions = {
    crossOrigin: true, // real CORS 200s, so the service worker can cache them (vite.config.ts)
    updateWhenIdle: false,
    updateInterval: 100,
    keepBuffer: 3,
  };
  const crisp = new PrefetchTileLayer(TILE_URL, {
    ...common,
    attribution: ATTRIBUTION,
    maxZoom: MAX_ZOOM,
    detectRetina: true,
    className: 'tiles-crisp',
    zIndex: 2,
  });
  if (!interactive || !retina) return [crisp];

  const underlay = new PrefetchTileLayer(TILE_URL, {
    ...common,
    // Same zoom ceiling as the crisp layer, which loses one level to detectRetina's zoom + 1.
    maxZoom: MAX_ZOOM - 1,
    prefetchMargin: UNDERLAY_PREFETCH_PX,
    className: 'tiles-underlay',
    zIndex: 1,
  });
  return [underlay, crisp];
}
