import { QueryClient } from '@tanstack/react-query';

export function createQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 5 * 60_000,
        gcTime: 30 * 60_000,
        retry: 1,
        refetchOnWindowFocus: true, // home-screen app resumed → refresh prices
      },
    },
  });
}

export const queryKeys = {
  stationsNearby: (key: string) => ['stations', 'nearby', key] as const,
  stationsByIds: (ids: readonly string[]) => ['stations', 'ids', [...ids].sort().join(',')] as const,
  favorites: (userId: string) => ['favorites', userId] as const,
  preferences: (userId: string) => ['preferences', userId] as const,
  alerts: (userId: string) => ['alerts', userId] as const,
  geocode: (q: string) => ['geocode', q] as const,
};
