import { lazy, Suspense } from 'react';
import type { LeafletMapProps } from './LeafletMap';

const loadMap = () => import('./LeafletMap');
const LeafletMap = lazy(loadMap);

/** Starts downloading the Leaflet chunk ahead of time (e.g. on idle from the home screen). */
export const preloadMap = () => void loadMap();

/** Leaflet (~40 kB gz) lives in its own chunk, fetched only when a map is shown. */
export function LazyMap(props: LeafletMapProps) {
  return (
    <Suspense fallback={<div className="leaflet-host map-surface" style={{ position: 'absolute', inset: 0 }} aria-hidden />}>
      <LeafletMap {...props} />
    </Suspense>
  );
}
