import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { QueryClient } from '@tanstack/react-query';
import { vi } from 'vitest';
import { AppProviders } from '../app/App';
import { useAuthState } from '../features/auth/AuthProvider';
import type { Services } from '../app/services';
import { CachedStationRepository } from '../infrastructure/cache/CachedStationRepository';
import { TtlCache } from '../infrastructure/cache/TtlCache';
import { LocalPriceHistoryStore } from '../infrastructure/history/LocalPriceHistoryStore';
import { LocalAuthService } from '../infrastructure/local/LocalAuthService';
import { LocalAlertsRepository, LocalFavoritesRepository, LocalPreferencesRepository } from '../infrastructure/local/LocalUserDataRepositories';
import { MemoryKeyValueStore } from '../infrastructure/storage/LocalKeyValueStore';
import type { Station } from '../domain/station';
import { DEFAULT_PREFERENCES } from '../domain/user';

/** Mirrors the auth guard: renders children once the session is restored. */
function SignedIn({ children }: { children: ReactNode }) {
  const { user } = useAuthState();
  return user ? children : null;
}

export interface TestContext {
  services: Services;
  queryClient: QueryClient;
  findNearby: ReturnType<typeof vi.fn>;
  userId: string;
  wrapper: (props: { children: ReactNode }) => ReactNode;
}

/** Builds an app context with in-memory adapters, a signed-in & onboarded user and a known location. */
export async function createTestContext(stations: Station[]): Promise<TestContext> {
  const store = new MemoryKeyValueStore();
  const auth = new LocalAuthService(store);
  const user = await auth.signUp('sam@mail.com', 'secret1');
  const preferences = new LocalPreferencesRepository(store);
  await preferences.save(user.id, { ...DEFAULT_PREFERENCES, onboarded: true });
  store.set('location', { position: { lat: 45.75, lon: 4.85 }, label: 'Ma position', source: 'gps' });

  const findNearby = vi.fn(async () => stations);
  const services: Services = {
    stations: new CachedStationRepository({ findNearby, findByIds: vi.fn(async () => []) }, new TtlCache<Station[]>(60_000)),
    auth,
    favorites: new LocalFavoritesRepository(store),
    preferences,
    alerts: new LocalAlertsRepository(store),
    geocoding: { search: vi.fn(async () => []) },
    geolocation: { getCurrentPosition: vi.fn(async () => ({ lat: 45.75, lon: 4.85 })) },
    store,
    history: new LocalPriceHistoryStore(store),
    backend: 'local',
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <AppProviders services={services} queryClient={queryClient}>
      <MemoryRouter>
        <SignedIn>{children}</SignedIn>
      </MemoryRouter>
    </AppProviders>
  );
  return { services, queryClient, findNearby, userId: user.id, wrapper };
}
