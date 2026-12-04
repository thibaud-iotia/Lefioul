import type { FuelType } from '../domain/fuel';
import type { Station, StationView } from '../domain/station';

let seq = 0;

export function makeStation(overrides: Partial<Station> & { gazole?: number; e10?: number; sp98?: number } = {}): Station {
  seq += 1;
  const { gazole = 1.72, e10, sp98, ...rest } = overrides;
  const prices: Station['prices'] = [
    { fuel: 'gazole' as FuelType, value: gazole, updatedAt: '2026-12-01T10:00:00Z' },
    ...(e10 !== undefined ? [{ fuel: 'e10' as FuelType, value: e10, updatedAt: '2026-12-01T10:00:00Z' }] : []),
    ...(sp98 !== undefined ? [{ fuel: 'sp98' as FuelType, value: sp98, updatedAt: '2026-12-01T10:00:00Z' }] : []),
  ];
  return {
    id: String(1000 + seq),
    address: `${seq} Rue Victor Hugo`,
    city: 'Lyon',
    postalCode: '69002',
    position: { lat: 45.75 + (seq % 50) * 0.001, lon: 4.85 },
    prices,
    services: ['Lavage automatique', 'Boutique alimentaire'],
    hours: { is24h: true, days: [] },
    ...rest,
  };
}

export function makeView(distance: number, overrides: Parameters<typeof makeStation>[0] = {}): StationView {
  return { ...makeStation(overrides), distance };
}

export function makeViews(count: number): StationView[] {
  return Array.from({ length: count }, (_, i) => makeView((i * 37) % 9000, { gazole: 1.6 + ((i * 13) % 40) / 100 }));
}
