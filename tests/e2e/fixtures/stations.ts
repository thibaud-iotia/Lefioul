/** Raw records in the exact shape returned by the open-data API (subset of fields). */

const ALWAYS_OPEN = JSON.stringify({
  '@automate-24-24': '',
  jour: Array.from({ length: 7 }, (_, i) => ({ '@id': String(i + 1), '@ferme': '', horaire: { '@ouverture': '00.00', '@fermeture': '00.00' } })),
});
const ALWAYS_CLOSED = JSON.stringify({
  jour: Array.from({ length: 7 }, (_, i) => ({ '@id': String(i + 1), '@ferme': '1' })),
});

const maj = new Date(Date.now() - 2 * 3600_000).toISOString();

interface Seed {
  id: number;
  adresse: string;
  lat: number;
  lon: number;
  gazole?: number;
  e10?: number;
  sp98?: number;
  closed?: boolean;
  services?: string[];
}

// User is at 45.764, 4.8357 (Lyon). Distances ≈ 350 m, 1.4 km, 2.1 km, 3 km, 4 km.
const SEEDS: Seed[] = [
  { id: 69002001, adresse: '12 Rue Victor Hugo', lat: 45.7609, lon: 4.8349, gazole: 1.72, e10: 1.81, sp98: 1.91, services: ['Lavage automatique', 'Boutique alimentaire'] },
  { id: 69003002, adresse: 'Place de la Gare', lat: 45.7605, lon: 4.8530, gazole: 1.78, e10: 1.84, services: ['Boutique non alimentaire'] },
  { id: 69009003, adresse: 'Route Nationale 6 Zone Nord', lat: 45.7829, lon: 4.8357, gazole: 1.66, e10: 1.79, sp98: 1.89, closed: true },
  { id: 69007004, adresse: '45 Avenue Jean Jaures', lat: 45.7375, lon: 4.8400, gazole: 1.75, e10: 1.77 },
  { id: 69005005, adresse: '3 Quai Fulchiron', lat: 45.7570, lon: 4.8800, gazole: 1.79, sp98: 1.95 },
  { id: 69008006, adresse: 'Boulevard des Etats Unis', lat: 45.7370, lon: 4.8650, e10: 1.74 },
];

export const STATIONS = SEEDS.map((s) => ({
  id: s.id,
  adresse: s.adresse,
  ville: 'Lyon',
  cp: '69000',
  geom: { lat: s.lat, lon: s.lon },
  horaires: s.closed ? ALWAYS_CLOSED : ALWAYS_OPEN,
  horaires_automate_24_24: 'Non',
  services_service: s.services ?? [],
  gazole_prix: s.gazole ?? null,
  gazole_maj: s.gazole ? maj : null,
  e10_prix: s.e10 ?? null,
  e10_maj: s.e10 ? maj : null,
  sp98_prix: s.sp98 ?? null,
  sp98_maj: s.sp98 ? maj : null,
}));

export const TITLES = {
  nearest: 'Lyon · Rue Victor Hugo',
  station2: 'Lyon · Pl. De La Gare',
  cheapest: 'Lyon · Rte Nat. 6 Zone Nord',
} as const;
