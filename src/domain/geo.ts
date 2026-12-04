export interface Coordinates {
  readonly lat: number;
  readonly lon: number;
}

const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance in meters (haversine). */
export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** "350 m" / "2,1 km" (French formatting, as in the mockups). */
export function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters / 10) * 10} m`;
  return `${(meters / 1000).toFixed(1).replace('.', ',')} km`;
}

/** Rough urban driving ETA (~30 km/h average), "4 min". */
export function formatDriveTime(meters: number): string {
  const minutes = Math.max(1, Math.round(meters / 500));
  return `${minutes} min`;
}

/** Rounds coordinates so that nearby positions share the same cache key (~110 m grid). */
export function roundCoordinates(c: Coordinates, decimals = 3): Coordinates {
  const f = 10 ** decimals;
  return { lat: Math.round(c.lat * f) / f, lon: Math.round(c.lon * f) / f };
}
