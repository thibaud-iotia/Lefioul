import type {
  AlertsRepository,
  AuthService,
  FavoritesRepository,
  GeocodingService,
  GeolocationService,
  KeyValueStore,
  PreferencesRepository,
  PriceHistoryStore,
} from '../ports';
import type { Station } from '../domain/station';
import { OpenDataStationRepository } from '../infrastructure/opendata/OpenDataStationRepository';
import { CachedStationRepository } from '../infrastructure/cache/CachedStationRepository';
import { TtlCache } from '../infrastructure/cache/TtlCache';
import { LocalKeyValueStore } from '../infrastructure/storage/LocalKeyValueStore';
import { LocalPriceHistoryStore } from '../infrastructure/history/LocalPriceHistoryStore';
import { BanGeocodingService } from '../infrastructure/geo/BanGeocodingService';
import { BrowserGeolocationService } from '../infrastructure/geo/BrowserGeolocationService';
import { LocalAuthService } from '../infrastructure/local/LocalAuthService';
import {
  LocalAlertsRepository,
  LocalFavoritesRepository,
  LocalPreferencesRepository,
} from '../infrastructure/local/LocalUserDataRepositories';

/** Everything the UI may depend on — abstractions only. */
export interface Services {
  readonly stations: CachedStationRepository;
  readonly auth: AuthService;
  readonly favorites: FavoritesRepository;
  readonly preferences: PreferencesRepository;
  readonly alerts: AlertsRepository;
  readonly geocoding: GeocodingService;
  readonly geolocation: GeolocationService;
  readonly store: KeyValueStore;
  readonly history: PriceHistoryStore;
  readonly backend: 'supabase' | 'local';
}

const STATIONS_TTL_MS = 5 * 60_000; // mirrors the API Cache-Control max-age

/**
 * Composition root. The only place that knows concrete implementations.
 * Supabase is imported lazily so it's not in the bundle path when not configured.
 */
export async function createServices(env: ImportMetaEnv = import.meta.env): Promise<Services> {
  const store = new LocalKeyValueStore();
  const common = {
    stations: new CachedStationRepository(
      new OpenDataStationRepository(),
      new TtlCache<Station[]>(STATIONS_TTL_MS, store, 'stations'),
    ),
    geocoding: new BanGeocodingService(),
    geolocation: new BrowserGeolocationService(),
    store,
    history: new LocalPriceHistoryStore(store),
  };

  if (env.VITE_SUPABASE_URL && env.VITE_SUPABASE_ANON_KEY) {
    const { createSupabaseServices } = await import('../infrastructure/supabase/createSupabaseServices');
    return { ...common, ...createSupabaseServices(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_ANON_KEY), backend: 'supabase' };
  }

  return {
    ...common,
    auth: new LocalAuthService(store),
    favorites: new LocalFavoritesRepository(store),
    preferences: new LocalPreferencesRepository(store),
    alerts: new LocalAlertsRepository(store),
    backend: 'local',
  };
}
