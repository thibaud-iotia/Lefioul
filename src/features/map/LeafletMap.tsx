import { memo, useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './map.css';
import type { FuelType } from '../../domain/fuel';
import type { Coordinates } from '../../domain/geo';
import { formatPrice } from '../../domain/format';
import { getPrice, stationTitle, type StationView } from '../../domain/station';

export interface LeafletMapProps {
  center: Coordinates;
  stations: readonly StationView[];
  fuel: FuelType;
  bestIds: ReadonlySet<string>;
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  interactive?: boolean;
  zoom?: number;
  /** Extra bottom padding (px) so pins aren't hidden behind the bottom sheet. */
  bottomInset?: number;
  /** Draw the blue "you are here" dot at `center` (false when center is a station). */
  showUser?: boolean;
  /** Zoom so that `center` and every pin are visible (static previews). */
  fitToStations?: boolean;
}

/**
 * Plan IGN v2 (Géoplateforme, Etalab 2.0): free, no API key, France + DROM.
 * (CARTO basemaps now answer every keyless request with an "API KEY REQUIRED" tile.)
 * One layer for both themes: dark mode is a CSS filter on the tile pane (map.css).
 */
const TILE_URL =
  'https://data.geopf.fr/wmts?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2' +
  '&STYLE=normal&TILEMATRIXSET=PM&FORMAT=image/png&TILEMATRIX={z}&TILEROW={y}&TILECOL={x}';
const ATTRIBUTION = '&copy; <a href="https://www.ign.fr/" target="_blank" rel="noopener">IGN</a>';

function pinHtml(label: string, best: boolean, selected: boolean) {
  return `<span class="price-pin${best ? ' price-pin--best' : ''}${selected ? ' price-pin--selected' : ''}">${label}</span>`;
}

interface MarkerEntry {
  marker: L.Marker;
  signature: string;
}

/**
 * Imperative Leaflet adapter. The map is created once; on prop changes markers are
 * diffed by id and only those whose label/state changed get a new icon — no full
 * re-render of hundreds of DOM nodes when a filter changes.
 */
function LeafletMapImpl({
  center,
  stations,
  fuel,
  bestIds,
  selectedId,
  onSelect,
  interactive = true,
  zoom = 14,
  bottomInset = 0,
  showUser = true,
  fitToStations = false,
}: LeafletMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef(new Map<string, MarkerEntry>());
  const userRef = useRef<L.Marker | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;
  const centerRef = useRef(center);
  centerRef.current = center;

  // Create map once.
  useEffect(() => {
    if (!containerRef.current) return;
    const map = L.map(containerRef.current, {
      zoomControl: false,
      attributionControl: true,
      dragging: interactive,
      touchZoom: interactive,
      scrollWheelZoom: interactive,
      doubleClickZoom: interactive,
      boxZoom: false,
      keyboard: interactive,
      tapHold: false,
    }).setView([center.lat, center.lon], zoom);
    map.attributionControl.setPrefix(false);
    L.tileLayer(TILE_URL, { attribution: ATTRIBUTION, maxZoom: 19, detectRetina: true, crossOrigin: true }).addTo(map);
    mapRef.current = map;
    const markers = markersRef.current;
    // The container may get its final size after mount (flex layout, lazy CSS): keep Leaflet in sync.
    const resize = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
      const c = centerRef.current;
      if (fitToStations && markersRef.current.size > 0) {
        const bounds = L.latLngBounds([[c.lat, c.lon]]);
        markersRef.current.forEach(({ marker }) => bounds.extend(marker.getLatLng()));
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15, animate: false });
      } else if (!interactive) {
        map.setView([c.lat, c.lon], map.getZoom(), { animate: false });
      }
    });
    resize.observe(containerRef.current);
    return () => {
      resize.disconnect();
      map.remove();
      mapRef.current = null;
      userRef.current = null;
      markers.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Recenter + user dot when the reference position changes.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setView([center.lat, center.lon], map.getZoom(), { animate: false });
    if (bottomInset) map.panBy([0, bottomInset / 2], { animate: false });
    if (!showUser) return;
    const icon = L.divIcon({ className: 'pin-host', html: '<span class="user-dot"></span>', iconSize: [0, 0] });
    if (userRef.current) userRef.current.setLatLng([center.lat, center.lon]);
    else userRef.current = L.marker([center.lat, center.lon], { icon, interactive: false, keyboard: false }).addTo(map);
  }, [center.lat, center.lon, bottomInset, showUser]);

  // Diff markers.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const markers = markersRef.current;
    const seen = new Set<string>();

    for (const s of stations) {
      const price = getPrice(s, fuel)?.value;
      if (price === undefined) continue;
      seen.add(s.id);
      const label = formatPrice(price);
      const best = bestIds.has(s.id);
      const selected = s.id === selectedId;
      const signature = `${label}|${best}|${selected}`;
      const existing = markers.get(s.id);
      if (existing?.signature === signature) continue;

      const icon = L.divIcon({ className: 'pin-host', html: pinHtml(label, best, selected), iconSize: [0, 0] });
      if (existing) {
        existing.marker.setIcon(icon);
        existing.marker.setZIndexOffset(selected ? 2000 : best ? 1000 : 0);
        existing.signature = signature;
      } else {
        const marker = L.marker([s.position.lat, s.position.lon], {
          icon,
          title: `${stationTitle(s)} — ${label} €`,
          alt: stationTitle(s),
          zIndexOffset: selected ? 2000 : best ? 1000 : 0,
          keyboard: interactive,
        })
          .on('click', () => onSelectRef.current?.(s.id))
          .addTo(map);
        marker.getElement()?.setAttribute('data-testid', 'price-pin');
        markers.set(s.id, { marker, signature });
      }
    }
    for (const [id, entry] of markers) {
      if (!seen.has(id)) {
        entry.marker.remove();
        markers.delete(id);
      }
    }
    if (fitToStations && markers.size > 0) {
      const bounds = L.latLngBounds([[centerRef.current.lat, centerRef.current.lon]]);
      markers.forEach(({ marker }) => bounds.extend(marker.getLatLng()));
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15, animate: false });
    }
  }, [stations, fuel, bestIds, selectedId, interactive, fitToStations]);

  return <div ref={containerRef} className="leaflet-host map-surface" data-testid="map" />;
}

const LeafletMap = memo(LeafletMapImpl);
export default LeafletMap;
