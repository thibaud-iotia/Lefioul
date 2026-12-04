import type { FuelType } from './fuel';
import { distanceMeters, type Coordinates } from './geo';
import { getPrice, type Station, type StationView } from './station';

export type SortKey = 'distance' | 'price';

export function withDistance(stations: readonly Station[], origin: Coordinates): StationView[] {
  return stations.map((s) => ({ ...s, distance: distanceMeters(origin, s.position) }));
}

/** Keeps only stations selling the fuel, within the radius. */
export function filterStations(stations: readonly StationView[], fuel: FuelType, radiusMeters: number): StationView[] {
  return stations.filter((s) => s.distance <= radiusMeters && getPrice(s, fuel) !== undefined);
}

export function sortStations(stations: readonly StationView[], fuel: FuelType, key: SortKey): StationView[] {
  const copy = [...stations];
  if (key === 'distance') return copy.sort((a, b) => a.distance - b.distance);
  return copy.sort((a, b) => {
    const pa = getPrice(a, fuel)?.value ?? Infinity;
    const pb = getPrice(b, fuel)?.value ?? Infinity;
    return pa - pb || a.distance - b.distance;
  });
}

export function cheapest(stations: readonly StationView[], fuel: FuelType): StationView | undefined {
  let best: StationView | undefined;
  let bestPrice = Infinity;
  for (const s of stations) {
    const p = getPrice(s, fuel)?.value;
    if (p !== undefined && (p < bestPrice || (p === bestPrice && best && s.distance < best.distance))) {
      best = s;
      bestPrice = p;
    }
  }
  return best;
}

export function nearest(stations: readonly StationView[]): StationView | undefined {
  let best: StationView | undefined;
  for (const s of stations) if (!best || s.distance < best.distance) best = s;
  return best;
}

/** Ids of the cheapest station(s) — used to highlight the price in green. */
export function cheapestIds(stations: readonly StationView[], fuel: FuelType): ReadonlySet<string> {
  const best = cheapest(stations, fuel);
  if (!best) return new Set();
  const bestPrice = getPrice(best, fuel)!.value;
  return new Set(stations.filter((s) => getPrice(s, fuel)?.value === bestPrice).map((s) => s.id));
}
