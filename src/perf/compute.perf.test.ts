/**
 * Compute budgets for hot paths (run on every location / filter change).
 * Generous thresholds so CI machines don't flake, tight enough to catch O(n²) regressions.
 */
import { describe, expect, it } from 'vitest';
import { cheapestIds, filterStations, sortStations, withDistance } from '../domain/pricing';
import { evaluateAlerts } from '../domain/alerts';
import { mapRecord } from '../infrastructure/opendata/mapper';
import { makeStation } from '../test/fixtures';

const N = 5000;
const stations = Array.from({ length: N }, (_, i) =>
  makeStation({ gazole: 1.5 + (i % 50) / 100, position: { lat: 45 + (i % 100) / 100, lon: 4 + Math.floor(i / 100) / 100 } }),
);

function time(fn: () => void, runs = 5): number {
  fn(); // warm-up
  const start = performance.now();
  for (let i = 0; i < runs; i++) fn();
  return (performance.now() - start) / runs;
}

describe('compute budgets (5 000 stations)', () => {
  it('distance + filter + sort + cheapest < 25 ms', () => {
    const ms = time(() => {
      const views = withDistance(stations, { lat: 45.5, lon: 4.5 });
      const filtered = filterStations(views, 'gazole', 50_000);
      sortStations(filtered, 'gazole', 'price');
      cheapestIds(filtered, 'gazole');
    });
    expect(ms).toBeLessThan(25);
  });

  it('alert evaluation scales linearly (20 alerts) < 25 ms', () => {
    const views = withDistance(stations, { lat: 45.5, lon: 4.5 });
    const alerts = Array.from({ length: 20 }, (_, i) => ({
      id: String(i),
      stationId: i % 2 ? null : stations[i]!.id,
      stationLabel: 'x',
      fuel: 'gazole' as const,
      threshold: 1.6,
      radiusKm: 10,
      enabled: true,
    }));
    expect(time(() => evaluateAlerts(alerts, views))).toBeLessThan(25);
  });

  it('maps 100 raw API records < 10 ms', () => {
    const raw = Array.from({ length: 100 }, (_, i) => ({
      id: i,
      adresse: 'Rue X',
      ville: 'Lyon',
      geom: { lat: 45, lon: 4 },
      horaires: JSON.stringify({ jour: Array.from({ length: 7 }, (_, d) => ({ '@id': String(d + 1), horaire: { '@ouverture': '07.00', '@fermeture': '21.00' } })) }),
      gazole_prix: 1.7,
      gazole_maj: '2026-12-01T10:00:00Z',
    }));
    expect(time(() => raw.forEach(mapRecord))).toBeLessThan(10);
  });
});
