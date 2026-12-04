import { describe, expect, it } from 'vitest';
import { evaluateAlerts } from './alerts';
import { formatCentsDelta, formatPrice, formatRelativeTime } from './format';
import { distanceMeters, formatDistance, roundCoordinates } from './geo';
import { getOpenStatus, openStatusLabel } from './openingHours';
import { cheapest, cheapestIds, filterStations, nearest, sortStations } from './pricing';
import { shortAddress, stationTitle } from './station';
import type { PriceAlert } from './user';
import { makeView } from '../test/fixtures';

describe('format', () => {
  it('formats prices with a French comma', () => {
    expect(formatPrice(1.719)).toBe('1,72');
    expect(formatPrice(1.65, true)).toBe('1,65 €');
  });
  it('formats cent deltas', () => {
    expect(formatCentsDelta(-0.06)).toBe('−6 c');
    expect(formatCentsDelta(0.031)).toBe('+3 c');
    expect(formatCentsDelta(0)).toBe('même prix');
  });
  it('formats relative time', () => {
    const now = new Date('2026-12-02T12:00:00Z');
    expect(formatRelativeTime('2026-12-02T10:00:00Z', now)).toBe('il y a 2 h');
    expect(formatRelativeTime('2026-12-02T11:55:00Z', now)).toBe('il y a 5 min');
    expect(formatRelativeTime('2026-11-29T12:00:00Z', now)).toBe('il y a 3 j');
  });
});

describe('geo', () => {
  it('computes haversine distance', () => {
    const paris = { lat: 48.8566, lon: 2.3522 };
    const lyon = { lat: 45.764, lon: 4.8357 };
    expect(distanceMeters(paris, lyon) / 1000).toBeCloseTo(391.5, 0);
  });
  it('formats distances like the mockups', () => {
    expect(formatDistance(347)).toBe('350 m');
    expect(formatDistance(2100)).toBe('2,1 km');
  });
  it('rounds coordinates for cache keys', () => {
    expect(roundCoordinates({ lat: 45.76412, lon: 4.83571 }, 2)).toEqual({ lat: 45.76, lon: 4.84 });
  });
});

describe('opening hours', () => {
  const hours = {
    is24h: false,
    days: [
      { day: 3, closed: false, ranges: [{ open: 7 * 60, close: 22 * 60 }] }, // Wednesday
      { day: 7, closed: true, ranges: [] }, // Sunday
    ],
  };
  it('is open within range with closing time', () => {
    const status = getOpenStatus(hours, new Date('2026-12-02T15:00:00')); // Wednesday
    expect(status).toEqual({ kind: 'open', closesAt: 1320 });
    expect(openStatusLabel(status)).toBe('ferme 22h');
  });
  it('is closed before opening', () => {
    const status = getOpenStatus(hours, new Date('2026-12-02T06:00:00'));
    expect(status).toEqual({ kind: 'closed', opensAt: 420 });
    expect(openStatusLabel(status)).toBe('ouvre 7h');
  });
  it('handles closed days, 24/24 and unknown', () => {
    expect(getOpenStatus(hours, new Date('2026-12-06T12:00:00')).kind).toBe('closed');
    expect(getOpenStatus({ is24h: true, days: [] }).kind).toBe('always');
    expect(getOpenStatus(null).kind).toBe('unknown');
  });
  it('treats 00:00-00:00 as open all day', () => {
    const allDay = { is24h: false, days: [{ day: 3, closed: false, ranges: [{ open: 0, close: 0 }] }] };
    expect(getOpenStatus(allDay, new Date('2026-12-02T03:00:00')).kind).toBe('always');
  });
});

describe('pricing', () => {
  const a = makeView(350, { gazole: 1.72 });
  const b = makeView(1400, { gazole: 1.78 });
  const c = makeView(2100, { gazole: 1.66 });
  const noDiesel = { ...makeView(100), prices: [] };
  const all = [a, b, c, noDiesel];

  it('filters by fuel availability and radius', () => {
    expect(filterStations(all, 'gazole', 2000).map((s) => s.id)).toEqual([a.id, b.id]);
  });
  it('sorts by distance or price', () => {
    expect(sortStations([a, b, c], 'gazole', 'distance').map((s) => s.id)).toEqual([a.id, b.id, c.id]);
    expect(sortStations([a, b, c], 'gazole', 'price').map((s) => s.id)).toEqual([c.id, a.id, b.id]);
  });
  it('does not mutate the input', () => {
    const input = [b, a];
    sortStations(input, 'gazole', 'distance');
    expect(input).toEqual([b, a]);
  });
  it('finds cheapest and nearest', () => {
    expect(cheapest(all, 'gazole')?.id).toBe(c.id);
    expect(nearest(all)?.id).toBe(noDiesel.id);
    expect(cheapestIds(all, 'gazole')).toEqual(new Set([c.id]));
  });
});

describe('station naming', () => {
  it('builds a short title from the address', () => {
    expect(shortAddress('8,10,10 bis Rue Bailleul')).toBe('Rue Bailleul');
    expect(stationTitle({ address: '12 AVENUE DES FRERES LUMIERE', city: 'LYON' })).toBe('Lyon · Av. Des Freres Lumiere');
  });
});

describe('alerts', () => {
  const near = makeView(800, { gazole: 1.64 });
  const far = makeView(8000, { gazole: 1.6 });
  const base: PriceAlert = { id: 'a', stationId: null, stationLabel: 'x', fuel: 'gazole', threshold: 1.65, radiusKm: 5, enabled: true };

  it('triggers on any station in radius under threshold', () => {
    const [t] = evaluateAlerts([base], [near, far]);
    expect(t?.station.id).toBe(near.id);
    expect(t?.price).toBe(1.64);
  });
  it('ignores disabled alerts and stations above threshold', () => {
    expect(evaluateAlerts([{ ...base, enabled: false }], [near])).toEqual([]);
    expect(evaluateAlerts([{ ...base, threshold: 1.5 }], [near, far])).toEqual([]);
  });
  it('targets a specific station', () => {
    const res = evaluateAlerts([{ ...base, stationId: far.id, radiusKm: null }], [near, far]);
    expect(res[0]?.station.id).toBe(far.id);
  });
});
