import { useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../../app/ServicesContext';
import { queryKeys } from '../../app/queryClient';
import { DEFAULT_PREFERENCES, type UserPreferences } from '../../domain/user';
import { useAuthState } from '../auth/AuthProvider';

const mirrorKey = (userId: string) => `prefs-mirror:${userId}`;

/**
 * User preferences, stored remotely (per account) and mirrored locally so that
 * fuel/theme are known synchronously at boot (no theme flash, no layout jump).
 * `isLoading` is true while only the local mirror (or defaults) is available.
 */
export function usePreferences(): { prefs: UserPreferences; isLoading: boolean } {
  const { preferences, store } = useServices();
  const { user } = useAuthState();
  const userId = user?.id ?? 'anonymous';

  const query = useQuery({
    queryKey: queryKeys.preferences(userId),
    queryFn: async () => {
      const remote = await preferences.get(userId);
      const prefs = { ...DEFAULT_PREFERENCES, ...remote };
      store.set(mirrorKey(userId), prefs);
      return prefs;
    },
    enabled: user !== null,
    placeholderData: () => store.get<UserPreferences>(mirrorKey(userId)) ?? DEFAULT_PREFERENCES,
    staleTime: Infinity,
  });

  return { prefs: query.data ?? DEFAULT_PREFERENCES, isLoading: query.isPending || query.isPlaceholderData };
}

/** Stable updater with optimistic cache update. */
export function useUpdatePreferences(): (patch: Partial<UserPreferences>) => void {
  const { preferences, store } = useServices();
  const { user } = useAuthState();
  const queryClient = useQueryClient();
  const userId = user?.id ?? 'anonymous';

  const { mutate } = useMutation({
    mutationFn: (next: UserPreferences) => preferences.save(userId, next),
    onMutate: async (next) => {
      const key = queryKeys.preferences(userId);
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<UserPreferences>(key);
      queryClient.setQueryData(key, next);
      store.set(mirrorKey(userId), next);
      return { previous };
    },
    onError: (_e, _next, ctx) => {
      if (ctx?.previous) queryClient.setQueryData(queryKeys.preferences(userId), ctx.previous);
    },
  });

  return useCallback(
    (patch) => {
      const current =
        queryClient.getQueryData<UserPreferences>(queryKeys.preferences(userId)) ??
        store.get<UserPreferences>(mirrorKey(userId)) ??
        DEFAULT_PREFERENCES;
      mutate({ ...current, ...patch });
    },
    [mutate, queryClient, store, userId],
  );
}
