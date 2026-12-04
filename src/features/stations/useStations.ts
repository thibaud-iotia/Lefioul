import { useEffect, useMemo } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useServices } from '../../app/ServicesContext';
import { queryKeys } from '../../app/queryClient';
import { CachedStationRepository } from '../../infrastructure/cache/CachedStationRepository';
import type { FuelType } from '../../domain/fuel';
import { getOpenStatus, isOpenNow } from '../../domain/openingHours';
import { cheapest, cheapestIds, filterStations, nearest, sortStations, withDistance, type SortKey } from '../../domain/pricing';
import type { Station, StationView } from '../../domain/station';
import { useLocationState } from '../location/LocationProvider';
import { usePreferences } from '../preferences/usePreferences';

/**
 * Raw nearby stations for the current location & radius.
 * Cache layers: TanStack Query (memory, dedupe) → CachedStationRepository
 * (localStorage, TTL, offline fallback) → Service Worker (HTTP).
 */
export function useNearbyStationsQuery() {
  const { stations: repo, history } = useServices();
  const { location } = useLocationState();
  const { prefs } = usePreferences();

  const query = location ? { center: location.position, radiusKm: prefs.radiusKm } : null;
  const key = query ? CachedStationRepository.keyFor(query) : 'none';

  const result = useQuery({
    queryKey: queryKeys.stationsNearby(key),
    queryFn: ({ signal }) => repo.findNearby(query!, signal),
    enabled: query !== null,
    initialData: () => (query ? repo.peek(query) : undefined),
    initialDataUpdatedAt: 0, // treat persisted data as stale → instant paint + background refresh
    placeholderData: keepPreviousData,
  });

  useEffect(() => {
    if (result.data && !result.isPlaceholderData) history.record(result.data);
  }, [result.data, result.isPlaceholderData, history]);

  return result;
}

/** Stations enriched with distance. Memoized on data identity + position. */
export function useStationViews(): { stations: StationView[]; isLoading: boolean; error: Error | null; refetch: () => void } {
  const { location } = useLocationState();
  const { data, isLoading, error, refetch } = useNearbyStationsQuery();
  const position = location?.position;

  const stations = useMemo(
    () => (data && position ? withDistance(data, position) : []),
    // lat/lon primitives instead of the object → stable across re-renders
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data, position?.lat, position?.lon],
  );
  return { stations, isLoading, error, refetch };
}

export interface StationFilters {
  readonly fuel: FuelType;
  readonly sort: SortKey;
  readonly openOnly?: boolean;
}

/** Filtered + sorted selection, recomputed only when inputs change. */
export function useFilteredStations({ fuel, sort, openOnly = false }: StationFilters) {
  const { stations, isLoading, error, refetch } = useStationViews();
  const { prefs } = usePreferences();
  const radius = prefs.radiusKm * 1000;

  const filtered = useMemo(() => {
    const base = filterStations(stations, fuel, radius);
    return openOnly ? base.filter((s) => isOpenNow(getOpenStatus(s.hours))) : base;
  }, [stations, fuel, radius, openOnly]);

  const sorted = useMemo(() => sortStations(filtered, fuel, sort), [filtered, fuel, sort]);
  const bestIds = useMemo(() => cheapestIds(filtered, fuel), [filtered, fuel]);

  return { stations: sorted, bestIds, isLoading, error, refetch };
}

/** Cheapest + nearest for the hero card (1c). */
export function useHighlights(fuel: FuelType) {
  const { stations, isLoading, error, refetch } = useFilteredStations({ fuel, sort: 'distance' });
  return useMemo(
    () => ({ cheapest: cheapest(stations, fuel), nearest: nearest(stations), count: stations.length, isLoading, error, refetch }),
    [stations, fuel, isLoading, error, refetch],
  );
}

/** Stations by id (favorites / deep links), merged with nearby data when already loaded. */
export function useStationsByIds(ids: readonly string[]) {
  const { stations: repo } = useServices();
  const { location } = useLocationState();
  const { stations: nearby } = useStationViews();

  const missing = useMemo(() => {
    const known = new Set(nearby.map((s) => s.id));
    return ids.filter((id) => !known.has(id));
  }, [ids, nearby]);

  const { data: extra, isLoading } = useQuery({
    queryKey: queryKeys.stationsByIds(missing),
    queryFn: ({ signal }) => repo.findByIds(missing, signal),
    enabled: missing.length > 0,
  });

  const position = location?.position;
  const stations = useMemo(() => {
    const byId = new Map<string, Station | StationView>(nearby.map((s) => [s.id, s]));
    for (const s of extra ?? []) byId.set(s.id, s);
    return ids
      .map((id) => byId.get(id))
      .filter((s): s is Station | StationView => s !== undefined)
      .map((s): StationView => ('distance' in s ? s : withDistance([s], position ?? s.position)[0]!));
  }, [ids, nearby, extra, position]);

  return { stations, isLoading: missing.length > 0 && isLoading };
}

export function useStation(id: string | undefined) {
  const ids = useMemo(() => (id ? [id] : []), [id]);
  const { stations, isLoading } = useStationsByIds(ids);
  return { station: stations[0], isLoading };
}
