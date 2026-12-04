import { describe, expect, it, vi } from 'vitest';
import { mapRecord, parseHours } from './opendata/mapper';
import { OpenDataStationRepository } from './opendata/OpenDataStationRepository';
import { TtlCache } from './cache/TtlCache';
import { CachedStationRepository } from './cache/CachedStationRepository';
import { MemoryKeyValueStore } from './storage/LocalKeyValueStore';
import { LocalAuthService } from './local/LocalAuthService';
import { LocalPriceHistoryStore } from './history/LocalPriceHistoryStore';
import type { Station } from '../domain/station';
import type { StationRepository } from '../ports';
import { makeStation } from '../test/fixtures';

const RAW = {
  id: 75001003,
  adresse: '8,10,10 bis Rue Bailleul',
  ville: 'Paris',
  cp: '75001',
  geom: { lon: 2.341, lat: 48.861 },
  horaires:
    '{"@automate-24-24": "", "jour": [{"@id": "1", "@nom": "Lundi", "@ferme": "", "horaire": {"@ouverture": "07.00", "@fermeture": "21.30"}}, {"@id": "7", "@nom": "Dimanche", "@ferme": "1"}]}',
  horaires_automate_24_24: 'Non',
  services_service: ['Lavage manuel', 'Boutique non alimentaire'],
  gazole_prix: 2.51,
  gazole_maj: '2026-12-01T19:31:44+00:00',
  e10_prix: 2.32,
  e10_maj: '2026-12-01T19:31:45+00:00',
  e85_prix: null,
};

describe('open data mapper', () => {
  it('maps a raw record to a Station', () => {
    const s = mapRecord(RAW)!;
    expect(s.id).toBe('75001003');
    expect(s.position).toEqual({ lat: 48.861, lon: 2.341 });
    expect(s.prices.map((p) => p.fuel)).toEqual(['gazole', 'e10']);
    expect(s.hours?.days[0]).toEqual({ day: 1, closed: false, ranges: [{ open: 420, close: 1290 }] });
    expect(s.hours?.days[1]?.closed).toBe(true);
  });
  it('returns null without coordinates and tolerates bad JSON', () => {
    expect(mapRecord({ id: 1, geom: null })).toBeNull();
    expect(parseHours('{oops', 'Oui')).toEqual({ is24h: true, days: [] });
    expect(parseHours(null, 'Non')).toBeNull();
  });
});

describe('OpenDataStationRepository', () => {
  it('queries nearest stations within radius ordered by distance', async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ results: [RAW] })));
    const repo = new OpenDataStationRepository(fetchFn as unknown as typeof fetch, 'https://api.test/records');
    const stations = await repo.findNearby({ center: { lat: 48.85, lon: 2.35 }, radiusKm: 10 });
    expect(stations).toHaveLength(1);
    const url = new URL((fetchFn.mock.calls[0] as unknown as [string])[0]);
    expect(url.searchParams.get('where')).toBe("within_distance(geom, geom'POINT(2.35 48.85)', 10km)");
    expect(url.searchParams.get('order_by')).toBe("distance(geom, geom'POINT(2.35 48.85)')");
    expect(url.searchParams.get('limit')).toBe('100');
  });
  it('sanitizes ids in findByIds', async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ results: [] })));
    const repo = new OpenDataStationRepository(fetchFn as unknown as typeof fetch, 'https://api.test/records');
    await repo.findByIds(['12', "1 OR 1=1", '34']);
    const url = new URL((fetchFn.mock.calls[0] as unknown as [string])[0]);
    expect(url.searchParams.get('where')).toBe('id=12 OR id=34');
  });
  it('throws on HTTP error', async () => {
    const repo = new OpenDataStationRepository((async () => new Response('', { status: 503 })) as typeof fetch);
    await expect(repo.findNearby({ center: { lat: 0, lon: 0 }, radiusKm: 5 })).rejects.toThrow('503');
  });
});

describe('TtlCache', () => {
  it('expires entries after TTL but keeps stale values', () => {
    let now = 0;
    const cache = new TtlCache<number>(1000, undefined, 'ns', 10, () => now);
    cache.set('k', 1);
    expect(cache.get('k')).toBe(1);
    now = 1500;
    expect(cache.get('k')).toBeUndefined();
    expect(cache.getStale('k')).toBe(1);
  });
  it('evicts least recently used entries from memory', () => {
    const cache = new TtlCache<number>(1000, undefined, 'ns', 2);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.get('a');
    cache.set('c', 3);
    expect(cache.get('b')).toBeUndefined();
    expect(cache.get('a')).toBe(1);
  });
  it('rehydrates from the persistent store (cold start)', () => {
    const store = new MemoryKeyValueStore();
    new TtlCache<number>(1000, store).set('k', 42);
    expect(new TtlCache<number>(1000, store).get('k')).toBe(42);
  });
});

describe('CachedStationRepository', () => {
  const query = { center: { lat: 45.764, lon: 4.835 }, radiusKm: 10 };
  const make = (inner: StationRepository) => new CachedStationRepository(inner, new TtlCache<Station[]>(60_000));

  it('dedupes concurrent requests and caches results', async () => {
    const findNearby = vi.fn(async () => [makeStation()]);
    const repo = make({ findNearby, findByIds: vi.fn() });
    await Promise.all([repo.findNearby(query), repo.findNearby(query), repo.findNearby(query)]);
    await repo.findNearby({ ...query, center: { lat: 45.7641, lon: 4.8351 } }); // same ~1 km cell
    expect(findNearby).toHaveBeenCalledTimes(1);
  });
  it('falls back to stale data when offline', async () => {
    let now = 0;
    const cache = new TtlCache<Station[]>(1000, undefined, 'ns', 10, () => now);
    const station = makeStation();
    const findNearby = vi.fn().mockResolvedValueOnce([station]).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const repo = new CachedStationRepository({ findNearby, findByIds: vi.fn() }, cache);
    await repo.findNearby(query);
    now = 5000;
    await expect(repo.findNearby(query)).resolves.toEqual([station]);
    expect(findNearby).toHaveBeenCalledTimes(2);
  });
});

describe('LocalAuthService', () => {
  it('signs up, signs out and signs in again', async () => {
    const auth = new LocalAuthService(new MemoryKeyValueStore());
    const listener = vi.fn();
    auth.onChange(listener);
    const user = await auth.signUp('Sam@Mail.com', 'secret1');
    expect(user).toMatchObject({ email: 'sam@mail.com', displayName: 'Sam' });
    await auth.signOut();
    expect(await auth.getCurrentUser()).toBeNull();
    await expect(auth.signIn('sam@mail.com', 'wrong')).rejects.toThrow('incorrect');
    await auth.signIn('sam@mail.com', 'secret1');
    expect((await auth.getCurrentUser())?.id).toBe(user.id);
    expect(listener).toHaveBeenCalledTimes(3);
  });
  it('rejects duplicate accounts and weak passwords', async () => {
    const auth = new LocalAuthService(new MemoryKeyValueStore());
    await expect(auth.signUp('a@b.co', '123')).rejects.toThrow('6 caractères');
    await auth.signUp('a@b.co', '123456');
    await expect(auth.signUp('a@b.co', '123456')).rejects.toThrow('existe déjà');
  });
});

describe('LocalPriceHistoryStore', () => {
  it('records one point per day and keeps 30 days max', () => {
    const history = new LocalPriceHistoryStore(new MemoryKeyValueStore());
    for (let d = 1; d <= 35; d++) {
      const date = new Date(Date.UTC(2026, 9, d)).toISOString();
      history.record([{ ...makeStation({ id: 'X' }), prices: [{ fuel: 'gazole', value: 1.5 + d / 100, updatedAt: date }] }]);
    }
    const points = history.get('X', 'gazole');
    expect(points).toHaveLength(30);
    expect(points.at(-1)?.value).toBeCloseTo(1.85);
  });
});
