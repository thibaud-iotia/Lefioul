import type { GeocodingResult, GeocodingService } from '../../ports';

interface BanFeature {
  properties: { label: string };
  geometry: { coordinates: [number, number] };
}

/** Base Adresse Nationale (api-adresse.data.gouv.fr) — free, CORS enabled. */
export class BanGeocodingService implements GeocodingService {
  constructor(
    private readonly fetchFn: typeof fetch = (...args) => fetch(...args),
    private readonly endpoint = 'https://api-adresse.data.gouv.fr/search/',
  ) {}

  async search(text: string, signal?: AbortSignal): Promise<GeocodingResult[]> {
    const q = text.trim();
    if (q.length < 3) return [];
    const params = new URLSearchParams({ q, limit: '5', autocomplete: '1' });
    const res = await this.fetchFn(`${this.endpoint}?${params}`, { signal });
    if (!res.ok) throw new Error('Recherche d’adresse indisponible');
    const body = (await res.json()) as { features?: BanFeature[] };
    return (body.features ?? []).map((f) => ({
      label: f.properties.label,
      position: { lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0] },
    }));
  }
}
