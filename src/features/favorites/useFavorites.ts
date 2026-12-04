import { useCallback, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useServices } from '../../app/ServicesContext';
import { queryKeys } from '../../app/queryClient';
import { useCurrentUser } from '../auth/AuthProvider';

const EMPTY: string[] = [];

export function useFavoriteIds(): { ids: string[]; set: ReadonlySet<string> } {
  const { favorites } = useServices();
  const user = useCurrentUser();
  const { data } = useQuery({
    queryKey: queryKeys.favorites(user.id),
    queryFn: () => favorites.list(user.id),
    staleTime: Infinity,
  });
  const ids = data ?? EMPTY;
  const set = useMemo(() => new Set(ids), [ids]);
  return { ids, set };
}

/** Stable toggle (safe to pass to memoized rows) with optimistic update. */
export function useToggleFavorite(): (stationId: string) => void {
  const { favorites } = useServices();
  const user = useCurrentUser();
  const queryClient = useQueryClient();
  const key = queryKeys.favorites(user.id);

  const { mutate } = useMutation({
    mutationFn: ({ stationId, add }: { stationId: string; add: boolean }) =>
      add ? favorites.add(user.id, stationId) : favorites.remove(user.id, stationId),
    onMutate: async ({ stationId, add }) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<string[]>(key) ?? [];
      queryClient.setQueryData<string[]>(key, add ? [...previous, stationId] : previous.filter((id) => id !== stationId));
      return { previous };
    },
    onError: (_e, _v, ctx) => ctx && queryClient.setQueryData(key, ctx.previous),
  });

  return useCallback(
    (stationId: string) => {
      const current = queryClient.getQueryData<string[]>(key) ?? [];
      mutate({ stationId, add: !current.includes(stationId) });
    },
    // key is derived from user.id
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mutate, queryClient, user.id],
  );
}
