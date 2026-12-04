/**
 * Ports = abstractions the UI depends on (Dependency Inversion).
 * Each interface is small and focused (Interface Segregation): screens only
 * receive the capability they need through the services container.
 */
import type { Coordinates } from '../domain/geo';
import type { Station } from '../domain/station';
import type { NewPriceAlert, PriceAlert, UserPreferences, UserProfile } from '../domain/user';
import type { FuelType } from '../domain/fuel';

export interface StationQuery {
  readonly center: Coordinates;
  readonly radiusKm: number;
}

export interface StationRepository {
  findNearby(query: StationQuery, signal?: AbortSignal): Promise<Station[]>;
  findByIds(ids: readonly string[], signal?: AbortSignal): Promise<Station[]>;
}

export type OAuthProvider = 'google';

export interface AuthService {
  getCurrentUser(): Promise<UserProfile | null>;
  /** Returns an unsubscribe function. */
  onChange(listener: (user: UserProfile | null) => void): () => void;
  signIn(email: string, password: string): Promise<UserProfile>;
  signUp(email: string, password: string): Promise<UserProfile>;
  signInWithProvider(provider: OAuthProvider): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  updateDisplayName(name: string): Promise<UserProfile>;
  signOut(): Promise<void>;
  deleteAccount(): Promise<void>;
  readonly supportsOAuth: boolean;
}

export interface FavoritesRepository {
  list(userId: string): Promise<string[]>;
  add(userId: string, stationId: string): Promise<void>;
  remove(userId: string, stationId: string): Promise<void>;
}

export interface PreferencesRepository {
  get(userId: string): Promise<UserPreferences | null>;
  save(userId: string, prefs: UserPreferences): Promise<void>;
}

export interface AlertsRepository {
  list(userId: string): Promise<PriceAlert[]>;
  create(userId: string, alert: NewPriceAlert): Promise<PriceAlert>;
  update(userId: string, id: string, patch: Partial<NewPriceAlert>): Promise<void>;
  remove(userId: string, id: string): Promise<void>;
}

export interface GeocodingResult {
  readonly label: string;
  readonly position: Coordinates;
}

export interface GeocodingService {
  search(text: string, signal?: AbortSignal): Promise<GeocodingResult[]>;
}

export interface GeolocationService {
  getCurrentPosition(): Promise<Coordinates>;
}

export interface KeyValueStore {
  get<T>(key: string): T | undefined;
  set<T>(key: string, value: T): void;
  remove(key: string): void;
}

export interface PriceHistoryPoint {
  readonly date: string;
  readonly value: number;
}

export interface PriceHistoryStore {
  record(stations: readonly Station[]): void;
  get(stationId: string, fuel: FuelType): PriceHistoryPoint[];
}
