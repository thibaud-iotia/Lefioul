import { roundCoordinates } from '../../domain/geo';
import type { Station } from '../../domain/station';
import type { StationQuery, StationRepository } from '../../ports';
import type { TtlCache } from './TtlCache';

/**
 * Decorator (Open/Closed): adds caching + request de-duplication + offline fallback
 * to any StationRepository without modifying it.
 */
export class CachedStationRepository implements StationRepository {
  private readonly inflight = new Map<string, Promise<Station[]>>();

  constructor(
    private readonly inner: StationRepository,
    private readonly cache: TtlCache<Station[]>,
  ) {}

  static keyFor({ center, radiusKm }: StationQuery): string {
    const c = roundCoordinates(center, 2); // ~1 km grid — moving a few meters reuses the cache
    return `${c.lat},${c.lon},${radiusKm}`;
  }

  findNearby(query: StationQuery, signal?: AbortSignal): Promise<Station[]> {
    return this.cached(CachedStationRepository.keyFor(query), () => this.inner.findNearby(query, signal));
  }

  findByIds(ids: readonly string[], signal?: AbortSignal): Promise<Station[]> {
    if (ids.length === 0) return Promise.resolve([]);
    return this.cached(`ids:${[...ids].sort().join(',')}`, () => this.inner.findByIds(ids, signal));
  }

  private cached(key: string, load: () => Promise<Station[]>): Promise<Station[]> {
    const fresh = this.cache.get(key);
    if (fresh) return Promise.resolve(fresh);

    const pending = this.inflight.get(key);
    if (pending) return pending;

    const request = load()
      .then((stations) => {
        this.cache.set(key, stations);
        return stations;
      })
      .catch((error: unknown) => {
        const stale = this.cache.getStale(key);
        if (stale && !(error instanceof DOMException && error.name === 'AbortError')) return stale;
        throw error;
      })
      .finally(() => this.inflight.delete(key));

    this.inflight.set(key, request);
    return request;
  }

  /** Synchronous peek used to hydrate the UI instantly (initialData). */
  peek(query: StationQuery): Station[] | undefined {
    return this.cache.getStale(CachedStationRepository.keyFor(query));
  }
}
