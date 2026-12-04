import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LEGACY_CACHES, RELOAD_GUARD_MS, UPDATE_INTERVAL_MS, setupPwa, type PwaEnv, type RegisterSW } from './pwa';

type Options = Parameters<RegisterSW>[0];

function fakeRegistration(installing = false) {
  return {
    installing: installing ? ({} as ServiceWorker) : null,
    update: vi.fn().mockResolvedValue(undefined),
  } as unknown as ServiceWorkerRegistration & { update: ReturnType<typeof vi.fn> };
}

function setup(overrides: Partial<PwaEnv> = {}) {
  let options: Options = {};
  const register = vi.fn((o: Options) => {
    options = o;
  });
  const reload = vi.fn();
  const caches = { delete: vi.fn().mockResolvedValue(true) };
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  let clock = 1_000_000;
  const now = () => clock;
  const dispose = setupPwa({ register, reload, caches, storage, now, ...overrides });
  return {
    register,
    reload,
    caches,
    dispose,
    advance: (ms: number) => (clock += ms),
    registered: (reg: ServiceWorkerRegistration | undefined) => options.onRegisteredSW?.('/sw.js', reg),
    options: () => options,
  };
}

function setVisibility(state: DocumentVisibilityState) {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('setupPwa', () => {
  let dispose: (() => void) | undefined;
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    dispose?.();
    dispose = undefined;
    vi.useRealTimers();
    setVisibility('visible');
  });

  it('registers the worker immediately', () => {
    const t = setup();
    dispose = t.dispose;
    expect(t.register).toHaveBeenCalledOnce();
    expect(t.options().immediate).toBe(true);
  });

  it('purges legacy caches (old CARTO tiles)', () => {
    const t = setup();
    dispose = t.dispose;
    expect(LEGACY_CACHES).toContain('map-tiles');
    for (const name of LEGACY_CACHES) expect(t.caches.delete).toHaveBeenCalledWith(name);
  });

  it('checks for a new deploy every hour', () => {
    const t = setup();
    dispose = t.dispose;
    const reg = fakeRegistration();
    t.registered(reg);
    expect(reg.update).not.toHaveBeenCalled();
    vi.advanceTimersByTime(UPDATE_INTERVAL_MS);
    expect(reg.update).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(UPDATE_INTERVAL_MS);
    expect(reg.update).toHaveBeenCalledTimes(2);
  });

  it('checks for a new deploy when a home-screen app comes back to the foreground', () => {
    const t = setup();
    dispose = t.dispose;
    const reg = fakeRegistration();
    t.registered(reg);
    setVisibility('hidden');
    expect(reg.update).not.toHaveBeenCalled();
    setVisibility('visible');
    expect(reg.update).toHaveBeenCalledTimes(1);
  });

  it('skips the check while a worker is already installing', () => {
    const t = setup();
    dispose = t.dispose;
    const reg = fakeRegistration(true);
    t.registered(reg);
    setVisibility('visible');
    expect(reg.update).not.toHaveBeenCalled();
  });

  it('swallows update errors (offline)', async () => {
    const t = setup();
    dispose = t.dispose;
    const reg = fakeRegistration();
    reg.update.mockRejectedValue(new TypeError('Failed to fetch'));
    t.registered(reg);
    setVisibility('visible');
    await vi.runAllTicks();
    expect(reg.update).toHaveBeenCalledOnce();
  });

  it('ignores a missing registration', () => {
    const t = setup();
    dispose = t.dispose;
    expect(() => t.registered(undefined)).not.toThrow();
  });

  it('stops checking once disposed', () => {
    const t = setup();
    const reg = fakeRegistration();
    t.registered(reg);
    t.dispose();
    vi.advanceTimersByTime(UPDATE_INTERVAL_MS * 3);
    setVisibility('visible');
    expect(reg.update).not.toHaveBeenCalled();
  });

  it('reloads once when a lazy chunk from an old deploy is gone, without looping', () => {
    const t = setup();
    dispose = t.dispose;
    window.dispatchEvent(new Event('vite:preloadError'));
    expect(t.reload).toHaveBeenCalledOnce();
    // Same failure right after the reload: give up instead of looping.
    t.advance(1_000);
    window.dispatchEvent(new Event('vite:preloadError'));
    expect(t.reload).toHaveBeenCalledOnce();
    // Much later (another deploy): reload again.
    t.advance(RELOAD_GUARD_MS + 1);
    window.dispatchEvent(new Event('vite:preloadError'));
    expect(t.reload).toHaveBeenCalledTimes(2);
  });

  it('still reloads when storage is unavailable', () => {
    const storage = {
      getItem: () => {
        throw new Error('denied');
      },
      setItem: () => {},
    };
    const t = setup({ storage });
    dispose = t.dispose;
    window.dispatchEvent(new Event('vite:preloadError'));
    expect(t.reload).toHaveBeenCalledOnce();
  });
});
