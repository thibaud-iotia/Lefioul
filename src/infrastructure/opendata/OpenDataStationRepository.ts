import type { Station } from '../../domain/station';
import type { StationQuery, StationRepository } from '../../ports';
import { mapRecord, SELECTED_FIELDS, type RawStationRecord } from './mapper';

export const OPEN_DATA_ENDPOINT =
  'https://data.economie.gouv.fr/api/explore/v2.1/catalog/datasets/prix-des-carburants-en-france-flux-instantane-v2/records';

/** API hard limit per request. Results are ordered by distance, so we get the 100 nearest. */
const MAX_RESULTS = 100;

export class OpenDataStationRepository implements StationRepository {
  constructor(
    private readonly fetchFn: typeof fetch = (...args) => fetch(...args),
    private readonly endpoint = OPEN_DATA_ENDPOINT,
  ) {}

  async findNearby({ center, radiusKm }: StationQuery, signal?: AbortSignal): Promise<Station[]> {
    const point = `geom'POINT(${center.lon} ${center.lat})'`;
    const params = new URLSearchParams({
      select: SELECTED_FIELDS,
      where: `within_distance(geom, ${point}, ${radiusKm}km)`,
      order_by: `distance(geom, ${point})`,
      limit: String(MAX_RESULTS),
    });
    return this.request(params, signal);
  }

  async findByIds(ids: readonly string[], signal?: AbortSignal): Promise<Station[]> {
    const safe = ids.filter((id) => /^\d+$/.test(id)).slice(0, MAX_RESULTS);
    if (safe.length === 0) return [];
    const params = new URLSearchParams({
      select: SELECTED_FIELDS,
      where: safe.map((id) => `id=${id}`).join(' OR '),
      limit: String(MAX_RESULTS),
    });
    return this.request(params, signal);
  }

  private async request(params: URLSearchParams, signal?: AbortSignal): Promise<Station[]> {
    const res = await this.fetchFn(`${this.endpoint}?${params}`, { signal });
    if (!res.ok) throw new Error(`Prix carburants indisponibles (${res.status})`);
    const body = (await res.json()) as { results?: RawStationRecord[] };
    return (body.results ?? []).map(mapRecord).filter((s): s is Station => s !== null);
  }
}
