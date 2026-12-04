import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { createTestContext, type TestContext } from '../../test/harness';
import { queryKeys } from '../../app/queryClient';
import { DEFAULT_PREFERENCES, type UserPreferences } from '../../domain/user';
import type { PreferencesRepository } from '../../ports';
import { usePreferences, useUpdatePreferences } from './usePreferences';

const NOT_ONBOARDED: UserPreferences = { ...DEFAULT_PREFERENCES, onboarded: false };

/** Swaps the preferences backend of a test context (same services object the wrapper uses). */
function useBackend(ctx: TestContext, repo: PreferencesRepository) {
  Object.assign(ctx.services, { preferences: repo });
}

function usePrefsAndUpdate() {
  return { ...usePreferences(), update: useUpdatePreferences() };
}

async function renderPrefs(ctx: TestContext) {
  const hook = renderHook(usePrefsAndUpdate, { wrapper: ctx.wrapper });
  await waitFor(() => expect(hook.result.current.isLoading).toBe(false));
  return hook;
}

describe('usePreferences (local-first)', () => {
  it('applies a change synchronously, before the save resolves', async () => {
    const ctx = await createTestContext([]);
    await ctx.services.preferences.save(ctx.userId, NOT_ONBOARDED);
    const { result } = await renderPrefs(ctx);
    expect(result.current.prefs.onboarded).toBe(false);

    act(() => result.current.update({ onboarded: true }));
    // What the auth guard reads right after navigate('/') in the onboarding.
    expect(ctx.queryClient.getQueryData<UserPreferences>(queryKeys.preferences(ctx.userId))?.onboarded).toBe(true);
  });

  it('keeps a change the server rejected, and re-sends it on the next launch', async () => {
    const ctx = await createTestContext([]);
    const remote: { value: UserPreferences } = { value: NOT_ONBOARDED };
    const save = vi.fn(async () => {
      throw new Error('permission denied for table preferences');
    });
    useBackend(ctx, { get: async () => remote.value, save });

    const first = await renderPrefs(ctx);
    act(() => first.result.current.update({ onboarded: true }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(3), { timeout: 8000 }); // 1 try + 2 retries
    expect(first.result.current.prefs.onboarded).toBe(true); // no rollback → no redirect to the onboarding
    first.unmount();

    // App relaunch: new cache, server still has onboarded=false, and is now writable.
    const healed = vi.fn(async (_id: string, p: UserPreferences) => {
      remote.value = p;
    });
    useBackend(ctx, { get: async () => remote.value, save: healed });
    ctx.queryClient.clear();
    const second = renderHook(usePreferences, { wrapper: ctx.wrapper });
    await waitFor(() => expect(second.result.current.isLoading).toBe(false));
    expect(second.result.current.prefs.onboarded).toBe(true);
    expect(healed).toHaveBeenCalledWith(ctx.userId, expect.objectContaining({ onboarded: true }));
    expect(remote.value.onboarded).toBe(true);
  }, 15_000);

  it('uses the device copy when the server is unreachable', async () => {
    const ctx = await createTestContext([]);
    const first = await renderPrefs(ctx); // mirrors onboarded=true locally
    expect(first.result.current.prefs.onboarded).toBe(true);
    first.unmount();
    ctx.queryClient.clear();

    useBackend(ctx, {
      get: async () => {
        throw new Error('Failed to fetch');
      },
      save: async () => undefined,
    });
    const { result } = renderHook(usePreferences, { wrapper: ctx.wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.prefs.onboarded).toBe(true);
  });
});
