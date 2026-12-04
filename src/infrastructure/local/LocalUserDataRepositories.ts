import type { NewPriceAlert, PriceAlert, UserPreferences } from '../../domain/user';
import type { AlertsRepository, FavoritesRepository, KeyValueStore, PreferencesRepository } from '../../ports';

const randomId = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(16).slice(2)}`;

export class LocalFavoritesRepository implements FavoritesRepository {
  constructor(private readonly store: KeyValueStore) {}

  async list(userId: string): Promise<string[]> {
    return this.store.get<string[]>(this.key(userId)) ?? [];
  }
  async add(userId: string, stationId: string): Promise<void> {
    const ids = await this.list(userId);
    if (!ids.includes(stationId)) this.store.set(this.key(userId), [...ids, stationId]);
  }
  async remove(userId: string, stationId: string): Promise<void> {
    const ids = await this.list(userId);
    this.store.set(
      this.key(userId),
      ids.filter((id) => id !== stationId),
    );
  }
  private key(userId: string) {
    return `favorites:${userId}`;
  }
}

export class LocalPreferencesRepository implements PreferencesRepository {
  constructor(private readonly store: KeyValueStore) {}

  async get(userId: string): Promise<UserPreferences | null> {
    return this.store.get<UserPreferences>(`prefs:${userId}`) ?? null;
  }
  async save(userId: string, prefs: UserPreferences): Promise<void> {
    this.store.set(`prefs:${userId}`, prefs);
  }
}

export class LocalAlertsRepository implements AlertsRepository {
  constructor(private readonly store: KeyValueStore) {}

  async list(userId: string): Promise<PriceAlert[]> {
    return this.store.get<PriceAlert[]>(this.key(userId)) ?? [];
  }
  async create(userId: string, alert: NewPriceAlert): Promise<PriceAlert> {
    const created: PriceAlert = { ...alert, id: randomId() };
    this.store.set(this.key(userId), [...(await this.list(userId)), created]);
    return created;
  }
  async update(userId: string, id: string, patch: Partial<NewPriceAlert>): Promise<void> {
    const alerts = await this.list(userId);
    this.store.set(
      this.key(userId),
      alerts.map((a) => (a.id === id ? { ...a, ...patch } : a)),
    );
  }
  async remove(userId: string, id: string): Promise<void> {
    const alerts = await this.list(userId);
    this.store.set(
      this.key(userId),
      alerts.filter((a) => a.id !== id),
    );
  }
  private key(userId: string) {
    return `alerts:${userId}`;
  }
}
