import { describe, expect, it, vi } from 'vitest';
import { BrowserGeolocationService, GeolocationError } from './BrowserGeolocationService';

type Outcome = { lat: number; lon: number } | { code: number } | 'never';

/** Fake navigator.geolocation answering each call with the next outcome. */
function fakeGeo(...outcomes: Outcome[]) {
  const calls: PositionOptions[] = [];
  const geo = {
    getCurrentPosition: vi.fn((ok: PositionCallback, ko: PositionErrorCallback, options: PositionOptions) => {
      calls.push(options);
      const o = outcomes.shift() ?? 'never';
      if (o === 'never') return;
      // Real errors are plain objects in some engines: no PERMISSION_DENIED/TIMEOUT constants on the instance.
      if ('code' in o) ko({ code: o.code, message: '' } as GeolocationPositionError);
      else ok({ coords: { latitude: o.lat, longitude: o.lon } } as GeolocationPosition);
    }),
  } as unknown as Geolocation;
  return { geo, calls };
}

const service = (geolocation: Geolocation | undefined, extra: Partial<ConstructorParameters<typeof BrowserGeolocationService>[0]> = {}) =>
  new BrowserGeolocationService({ geolocation, isSecureContext: true, isIos: true, ...extra });

const failure = (p: Promise<unknown>) => p.then(() => { throw new Error('expected a failure'); }, (e: GeolocationError) => e);

describe('BrowserGeolocationService', () => {
  it('resolves with the low-accuracy fix when available', async () => {
    const { geo, calls } = fakeGeo({ lat: 45.76, lon: 4.83 });
    await expect(service(geo).getCurrentPosition()).resolves.toEqual({ lat: 45.76, lon: 4.83 });
    expect(calls).toHaveLength(1);
    expect(calls[0]?.enableHighAccuracy).toBe(false);
  });

  it('falls back to GPS when the network position is unavailable or times out', async () => {
    for (const code of [2, 3]) {
      const { geo, calls } = fakeGeo({ code }, { lat: 48.85, lon: 2.35 });
      await expect(service(geo).getCurrentPosition()).resolves.toEqual({ lat: 48.85, lon: 2.35 });
      expect(calls.map((c) => c.enableHighAccuracy)).toEqual([false, true]);
    }
  });

  it('maps numeric code 1 to "denied" without retrying, with platform help', async () => {
    const { geo, calls } = fakeGeo({ code: 1 });
    const ios = await failure(service(geo).getCurrentPosition());
    expect(ios.code).toBe('denied');
    expect(ios.message).toMatch(/Service de localisation > Sites web Safari/);
    expect(calls).toHaveLength(1);

    const android = await failure(service(fakeGeo({ code: 1 }).geo, { isIos: false }).getCurrentPosition());
    expect(android.code).toBe('denied');
    expect(android.message).toMatch(/Autorise la position pour ce site/);
  });

  it('reports "unavailable" when both attempts fail', async () => {
    const e = await failure(service(fakeGeo({ code: 2 }, { code: 2 }).geo).getCurrentPosition());
    expect(e.code).toBe('unavailable');
  });

  it('refuses early on insecure (http) pages and without the API', async () => {
    const { geo } = fakeGeo({ lat: 1, lon: 1 });
    expect((await failure(service(geo, { isSecureContext: false }).getCurrentPosition())).code).toBe('insecure');
    expect(geo.getCurrentPosition).not.toHaveBeenCalled();
    expect((await failure(service(undefined).getCurrentPosition())).code).toBe('unsupported');
  });

  it('gives up when the browser never calls back (ignored permission prompt)', async () => {
    vi.useFakeTimers();
    try {
      const { geo } = fakeGeo('never', 'never');
      const attempts = [{ enableHighAccuracy: false, timeout: 1000, maximumAge: 0 }];
      const pending = failure(service(geo, { attempts, watchdogGraceMs: 500 }).getCurrentPosition());
      await vi.advanceTimersByTimeAsync(1500);
      expect((await pending).code).toBe('timeout');
    } finally {
      vi.useRealTimers();
    }
  });
});
