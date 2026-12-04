import { FUEL_TYPES } from '../../domain/fuel';
import type { DayHours, FuelPrice, OpeningHours, Station } from '../../domain/station';

/** Raw record shape of the "prix-des-carburants-en-france-flux-instantane-v2" dataset (fields we select). */
export interface RawStationRecord {
  id: number | string;
  adresse?: string | null;
  ville?: string | null;
  cp?: string | null;
  geom?: { lat: number; lon: number } | null;
  horaires?: string | null;
  horaires_automate_24_24?: string | null;
  services_service?: string[] | null;
  [key: `${string}_prix` | `${string}_maj`]: number | string | null | undefined;
}

interface RawHoraire {
  '@ouverture'?: string;
  '@fermeture'?: string;
}
interface RawJour {
  '@id'?: string;
  '@ferme'?: string;
  horaire?: RawHoraire | RawHoraire[];
}

/** "07.30" → 450 minutes. */
const parseClock = (s: string | undefined): number | null => {
  if (!s) return null;
  const [h, m] = s.split(/[.:]/).map(Number);
  if (h === undefined || Number.isNaN(h)) return null;
  return h * 60 + (m ?? 0);
};

export function parseHours(raw: string | null | undefined, automate24: string | null | undefined): OpeningHours | null {
  const is24h = automate24 === 'Oui';
  if (!raw) return is24h ? { is24h, days: [] } : null;
  try {
    const parsed = JSON.parse(raw) as { jour?: RawJour[] };
    const days: DayHours[] = (parsed.jour ?? []).map((j) => {
      const horaires = j.horaire ? (Array.isArray(j.horaire) ? j.horaire : [j.horaire]) : [];
      const ranges = horaires
        .map((h) => ({ open: parseClock(h['@ouverture']), close: parseClock(h['@fermeture']) }))
        .filter((r): r is { open: number; close: number } => r.open !== null && r.close !== null);
      return { day: Number(j['@id']), closed: j['@ferme'] === '1', ranges };
    });
    return { is24h, days };
  } catch {
    return is24h ? { is24h, days: [] } : null;
  }
}

export function mapRecord(r: RawStationRecord): Station | null {
  if (!r.geom) return null;
  const prices: FuelPrice[] = [];
  for (const fuel of FUEL_TYPES) {
    const value = r[`${fuel}_prix`];
    const updatedAt = r[`${fuel}_maj`];
    if (typeof value === 'number' && value > 0) {
      prices.push({ fuel, value, updatedAt: typeof updatedAt === 'string' ? updatedAt : new Date(0).toISOString() });
    }
  }
  return {
    id: String(r.id),
    address: r.adresse ?? '',
    city: r.ville ?? '',
    postalCode: r.cp ?? '',
    position: { lat: r.geom.lat, lon: r.geom.lon },
    prices,
    services: r.services_service ?? [],
    hours: parseHours(r.horaires, r.horaires_automate_24_24),
  };
}

export const SELECTED_FIELDS = [
  'id',
  'adresse',
  'ville',
  'cp',
  'geom',
  'horaires',
  'horaires_automate_24_24',
  'services_service',
  ...FUEL_TYPES.flatMap((f) => [`${f}_prix`, `${f}_maj`]),
].join(',');
