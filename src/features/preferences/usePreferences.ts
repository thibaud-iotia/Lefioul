import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../../app/ServicesContext';
import { queryKeys } from '../../app/queryClient';
import { DEFAULT_PREFERENCES, type UserPreferences } from '../../domain/user';
import { useAuthState } from '../auth/AuthProvider';

const mirrorKey = (userId: string) => `prefs-mirror:${userId}`;
/** Set while a local change has not been confirmed by the server (value = id of the latest pending save). */
const pendingKey = (userId: string) => `prefs-pending:${userId}`;

/**
 * User preferences, stored remotely (per account) and mirrored locally so that
 * fuel/theme are known synchronously at boot (no theme flash, no layout jump).
 * `isLoading` is true while only the local mirror (or defaults) is available.
 *
 * Local-first: a change made on this device is never lost because the server could not be
 * reached (or rejected the write). It stays in the mirror, flagged "pending", and is pushed
 * again on the next fetch. Otherwise a failed save of `onboarded: true` would send the user
 * back to the onboarding forever.
 */
export function usePreferences(): { prefs: UserPreferences; isLoading: boolean } {
  const { preferences, store } = useServices();
  const { user } = useAuthState();
  const userId = user?.id ?? 'anonymous';

  const query = useQuery({
    queryKey: queryKeys.preferences(userId),
    queryFn: async () => {
      const local = store.get<UserPreferences>(mirrorKey(userId));
      const pending = store.get<string>(pendingKey(userId));
      if (local && pending) {
        try {
          await preferences.save(userId, local);
          if (store.get<string>(pendingKey(userId)) === pending) store.remove(pendingKey(userId));
        } catch {
          /* still unreachable: keep the device copy, retry next time */
        }
        return local;
      }
      let remote: UserPreferences | null;
      try {
        remote = await preferences.get(userId);
      } catch (e) {
        if (local) return local; // offline / backend down: the device copy is good enough
        throw e;
      }
      const prefs = { ...DEFAULT_PREFERENCES, ...remote };
      store.set(mirrorKey(userId), prefs);
      return prefs;
    },
    enabled: user !== null,
    placeholderData: () => store.get<UserPreferences>(mirrorKey(userId)) ?? DEFAULT_PREFERENCES,
    staleTime: Infinity,
  });

  const prefs = query.data ?? store.get<UserPreferences>(mirrorKey(userId)) ?? DEFAULT_PREFERENCES;
  return { prefs, isLoading: query.isPending || query.isPlaceholderData };
}

const newSaveId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Stable updater with optimistic cache update. */
export function useUpdatePreferences(): (patch: Partial<UserPreferences>) => void {
  const { preferences, store } = useServices();
  const { user } = useAuthState();
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'anonymous';

  const { mutate } = useMutation({
    // Saves run one after another: the server never ends up with an older value than the device.
    scope: { id: `preferences:${userId}` },
    mutationFn: ({ next }: { next: UserPreferences; saveId: string }) => preferences.save(userId, next),
    retry: 2,
    onMutate: async ({ next }) => {
      // An in-flight fetch, once cancelled, reverts the cache to its pre-fetch value: re-apply ours after it.
      const key = queryKeys.preferences(userId);
      await queryClient.cancelQueries({ queryKey: key });
      queryClient.setQueryData(key, next);
    },
    onSuccess: (_data, { saveId }) => {
      if (store.get<string>(pendingKey(userId)) === saveId) store.remove(pendingKey(userId));
    },
    // No rollback on error: the change is kept locally (still flagged pending) and re-sent on next fetch.
  });

  return useCallback(
    (patch) => {
      const key = queryKeys.preferences(userId);
      const current = queryClient.getQueryData<UserPreferences>(key) ?? store.get<UserPreferences>(mirrorKey(userId)) ?? DEFAULT_PREFERENCES;
      const next = { ...current, ...patch };
      const saveId = newSaveId();
      // Synchronous optimistic update: a navigate() right after (onboarding → home) already sees the new value.
      queryClient.setQueryData(key, next);
      store.set(mirrorKey(userId), next);
      store.set(pendingKey(userId), saveId);
      mutate({ next, saveId });
    },
    [mutate, queryClient, store, userId],
  );
}
