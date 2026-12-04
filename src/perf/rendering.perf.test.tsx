/**
 * Render-performance tests: memoization, context splitting, HOC profiling.
 * They assert *how many times* components render, so regressions (an inline
 * object prop, a missing useCallback…) fail CI instead of silently slowing the app.
 */
import { memo, useState } from 'react';
import { act, render, renderHook, screen, waitFor, fireEvent } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestContext } from '../test/harness';
import { makeStation } from '../test/fixtures';
import { renderTracker } from './renderTracker';
import { withRenderProfiler } from './withRenderProfiler';

// Count row renders through FavoriteStar: each row renders exactly one star,
// with an inline onToggle → the star renders iff its row renders.
const starRenders = vi.hoisted(() => ({ count: 0 }));
vi.mock('../ui/ds', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../ui/ds')>();
  return {
    ...actual,
    FavoriteStar: (props: Parameters<typeof actual.FavoriteStar>[0]) => {
      starRenders.count += 1;
      return <actual.FavoriteStar {...props} />;
    },
  };
});

// Spy on pure selectors to verify useMemo caching.
const pricingSpy = vi.hoisted(() => ({ sort: 0 }));
vi.mock('../domain/pricing', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../domain/pricing')>();
  return {
    ...actual,
    sortStations: (...args: Parameters<typeof actual.sortStations>) => {
      pricingSpy.sort += 1;
      return actual.sortStations(...args);
    },
  };
});

const { StationList } = await import('../features/list/StationList');
const { useFilteredStations } = await import('../features/stations/useStations');
const { useAuthActions, useAuthState } = await import('../features/auth/AuthProvider');
const { withDistance } = await import('../domain/pricing');

const STATIONS = Array.from({ length: 100 }, (_, i) => makeStation({ gazole: 1.6 + (i % 30) / 100 }));
const VIEWS = withDistance(STATIONS, { lat: 45.75, lon: 4.85 });
const NO_BEST = new Set<string>();

beforeEach(() => {
  starRenders.count = 0;
  pricingSpy.sort = 0;
  renderTracker.reset();
});

describe('StationList memoization', () => {
  it('toggling one favorite re-renders exactly one row out of 100', async () => {
    const ctx = await createTestContext(STATIONS);
    render(<StationList stations={VIEWS} fuel="gazole" bestIds={NO_BEST} />, { wrapper: ctx.wrapper });
    await waitFor(() => expect(screen.getAllByTestId('station-item')).toHaveLength(100));
    const initial = starRenders.count;
    expect(initial).toBeGreaterThanOrEqual(100);

    starRenders.count = 0;
    const stars = screen.getAllByRole('button', { name: /Ajouter .* aux favoris/ });
    await act(async () => fireEvent.click(stars[5]!));
    await waitFor(() => expect(screen.getAllByRole('button', { name: /Retirer .* des favoris/ })).toHaveLength(1));

    expect(starRenders.count).toBe(1);
  });

  it('an unrelated parent state change does not re-render rows', async () => {
    const ctx = await createTestContext(STATIONS);
    function Parent() {
      const [n, setN] = useState(0);
      return (
        <>
          <button onClick={() => setN(n + 1)}>bump {n}</button>
          <StationList stations={VIEWS} fuel="gazole" bestIds={NO_BEST} />
        </>
      );
    }
    render(<Parent />, { wrapper: ctx.wrapper });
    await waitFor(() => expect(screen.getAllByTestId('station-item')).toHaveLength(100));
    starRenders.count = 0;
    for (let i = 0; i < 5; i++) fireEvent.click(screen.getByText(/bump/));
    expect(screen.getByText('bump 5')).toBeInTheDocument();
    expect(starRenders.count).toBe(0);
  });
});

describe('useFilteredStations (useMemo selectors)', () => {
  it('sorts once per input change, not once per render', async () => {
    const ctx = await createTestContext(STATIONS);
    const { result, rerender } = renderHook(({ sort }: { sort: 'distance' | 'price' }) => useFilteredStations({ fuel: 'gazole', sort }), {
      wrapper: ctx.wrapper,
      initialProps: { sort: 'distance' },
    });
    await waitFor(() => expect(result.current.stations.length).toBe(100));
    const afterLoad = pricingSpy.sort;
    const firstResult = result.current.stations;

    for (let i = 0; i < 10; i++) rerender({ sort: 'distance' });
    expect(pricingSpy.sort).toBe(afterLoad);
    expect(result.current.stations).toBe(firstResult); // referential stability

    rerender({ sort: 'price' });
    expect(pricingSpy.sort).toBe(afterLoad + 1);
  });

  it('network layer is hit once for many consumers (TanStack Query + repository cache)', async () => {
    const ctx = await createTestContext(STATIONS);
    const hooks = Array.from({ length: 5 }, () => renderHook(() => useFilteredStations({ fuel: 'gazole', sort: 'price' }), { wrapper: ctx.wrapper }));
    await waitFor(() => hooks.forEach((h) => expect(h.result.current.stations.length).toBe(100)));
    expect(ctx.findNearby).toHaveBeenCalledTimes(1);
  });
});

describe('withRenderProfiler HOC + context splitting', () => {
  it('records mounts and updates', async () => {
    const ctx = await createTestContext([]);
    const Counter = withRenderProfiler(function Counter() {
      const [n, setN] = useState(0);
      return <button onClick={() => setN(n + 1)}>n={n}</button>;
    }, 'Counter');
    render(<Counter />, { wrapper: ctx.wrapper });
    fireEvent.click(await screen.findByText('n=0'));
    fireEvent.click(screen.getByText('n=1'));
    expect(renderTracker.get('Counter')).toMatchObject({ mounts: 1, updates: 2 });
  });

  it('action-only consumers do not re-render when auth state changes', async () => {
    const ctx = await createTestContext([]);
    const ActionsOnly = withRenderProfiler(
      memo(function ActionsOnly() {
        const { signOut } = useAuthActions();
        return <button onClick={() => void signOut()}>logout</button>;
      }),
      'ActionsOnly',
    );
    const StateReader = withRenderProfiler(
      memo(function StateReader() {
        const { user } = useAuthState();
        return <span>{user?.displayName ?? 'anon'}</span>;
      }),
      'StateReader',
    );
    function Harness() {
      const { updateDisplayName } = useAuthActions();
      return (
        <>
          <ActionsOnly />
          <StateReader />
          <button onClick={() => void updateDisplayName('Alex')}>rename</button>
        </>
      );
    }
    render(<Harness />, { wrapper: ctx.wrapper });
    await screen.findByText('Sam');
    const before = renderTracker.get('ActionsOnly').count;
    await act(async () => fireEvent.click(screen.getByText('rename')));
    await screen.findByText('Alex');
    expect(renderTracker.get('ActionsOnly').count).toBe(before);
    expect(renderTracker.get('StateReader').updates).toBeGreaterThan(0);
  });
});
