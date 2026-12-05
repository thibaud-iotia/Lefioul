import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Coordinates } from '../../domain/geo';
import { useMapTilePreload } from './useMapTilePreload';

const LYON = { lat: 45.764, lon: 4.8357 };
const PARIS = { lat: 48.8566, lon: 2.3522 };

async function flush() {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

describe('useMapTilePreload', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // jsdom has no requestIdleCallback: the hook falls back to a timer, like Safari < 18.
    expect(window.requestIdleCallback).toBeUndefined();
  });
  afterEach(() => vi.useRealTimers());

  function setup() {
    const cancel = vi.fn();
    const preloadMapTab = vi.fn((_center: Coordinates) => ({ cancel }));
    const load = vi.fn(() => Promise.resolve(preloadMapTab));
    return { cancel, preloadMapTab, load };
  }

  it('waits for the screen to be ready, then for an idle moment', async () => {
    const { preloadMapTab, load } = setup();
    const { rerender } = renderHook(({ enabled }) => useMapTilePreload(LYON, enabled, load), { initialProps: { enabled: false } });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).not.toHaveBeenCalled();

    rerender({ enabled: true });
    await vi.advanceTimersByTimeAsync(1000);
    expect(load).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1000);
    await flush();
    expect(preloadMapTab).toHaveBeenCalledWith(LYON);
  });

  it('no position yet: nothing', async () => {
    const { load } = setup();
    renderHook(() => useMapTilePreload(null, true, load));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).not.toHaveBeenCalled();
  });

  it('a new position: the old preload stops, a new one starts there', async () => {
    const { cancel, preloadMapTab, load } = setup();
    const { rerender } = renderHook(({ at }) => useMapTilePreload(at, true, load), { initialProps: { at: LYON } });
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    rerender({ at: { ...LYON } }); // same place, new object: nothing restarts
    expect(cancel).not.toHaveBeenCalled();

    rerender({ at: PARIS });
    expect(cancel).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    expect(preloadMapTab).toHaveBeenLastCalledWith(PARIS);
  });

  it('leaving the screen stops the preload, or keeps it from starting', async () => {
    const started = setup();
    const a = renderHook(() => useMapTilePreload(LYON, true, started.load));
    await vi.advanceTimersByTimeAsync(2000);
    await flush();
    a.unmount();
    expect(started.cancel).toHaveBeenCalledTimes(1);

    const early = setup();
    const b = renderHook(() => useMapTilePreload(LYON, true, early.load));
    b.unmount();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(early.load).not.toHaveBeenCalled();
  });

  it('app in the background at that moment: skipped', async () => {
    const { load } = setup();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    renderHook(() => useMapTilePreload(LYON, true, load));
    await vi.advanceTimersByTimeAsync(10_000);
    expect(load).not.toHaveBeenCalled();
    visibility.mockRestore();
  });
});
