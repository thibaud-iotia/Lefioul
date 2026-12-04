import type { SupabaseClient } from '@supabase/supabase-js';
import { isFuelType, DEFAULT_FUEL } from '../../domain/fuel';
import type { NewPriceAlert, PriceAlert, ThemePreference, UserPreferences } from '../../domain/user';
import type { AlertsRepository, FavoritesRepository, PreferencesRepository } from '../../ports';

function check(error: { message: string } | null): void {
  if (error) throw new Error(error.message);
}

export class SupabaseFavoritesRepository implements FavoritesRepository {
  constructor(private readonly client: SupabaseClient) {}

  async list(userId: string): Promise<string[]> {
    const { data, error } = await this.client
      .from('favorites')
      .select('station_id')
      .eq('user_id', userId)
      .order('created_at');
    check(error);
    return (data ?? []).map((r: { station_id: string }) => r.station_id);
  }
  async add(userId: string, stationId: string): Promise<void> {
    const { error } = await this.client.from('favorites').upsert({ user_id: userId, station_id: stationId });
    check(error);
  }
  async remove(userId: string, stationId: string): Promise<void> {
    const { error } = await this.client.from('favorites').delete().eq('user_id', userId).eq('station_id', stationId);
    check(error);
  }
}

interface PreferencesRow {
  fuel: string;
  radius_km: number;
  theme: ThemePreference;
  onboarded: boolean;
}

export class SupabasePreferencesRepository implements PreferencesRepository {
  constructor(private readonly client: SupabaseClient) {}

  async get(userId: string): Promise<UserPreferences | null> {
    const { data, error } = await this.client
      .from('preferences')
      .select('fuel, radius_km, theme, onboarded')
      .eq('user_id', userId)
      .maybeSingle<PreferencesRow>();
    check(error);
    if (!data) return null;
    return {
      fuel: isFuelType(data.fuel) ? data.fuel : DEFAULT_FUEL,
      radiusKm: data.radius_km,
      theme: data.theme,
      onboarded: data.onboarded,
    };
  }
  async save(userId: string, p: UserPreferences): Promise<void> {
    const { error } = await this.client.from('preferences').upsert({
      user_id: userId,
      fuel: p.fuel,
      radius_km: p.radiusKm,
      theme: p.theme,
      onboarded: p.onboarded,
    });
    check(error);
  }
}

interface AlertRow {
  id: string;
  station_id: string | null;
  station_label: string;
  fuel: string;
  threshold: number;
  radius_km: number | null;
  enabled: boolean;
}

const fromRow = (r: AlertRow): PriceAlert => ({
  id: r.id,
  stationId: r.station_id,
  stationLabel: r.station_label,
  fuel: isFuelType(r.fuel) ? r.fuel : DEFAULT_FUEL,
  threshold: Number(r.threshold),
  radiusKm: r.radius_km,
  enabled: r.enabled,
});

const toRow = (a: Partial<NewPriceAlert>) => ({
  ...(a.stationId !== undefined && { station_id: a.stationId }),
  ...(a.stationLabel !== undefined && { station_label: a.stationLabel }),
  ...(a.fuel !== undefined && { fuel: a.fuel }),
  ...(a.threshold !== undefined && { threshold: a.threshold }),
  ...(a.radiusKm !== undefined && { radius_km: a.radiusKm }),
  ...(a.enabled !== undefined && { enabled: a.enabled }),
});

export class SupabaseAlertsRepository implements AlertsRepository {
  constructor(private readonly client: SupabaseClient) {}

  async list(userId: string): Promise<PriceAlert[]> {
    const { data, error } = await this.client
      .from('price_alerts')
      .select('*')
      .eq('user_id', userId)
      .order('created_at');
    check(error);
    return ((data ?? []) as AlertRow[]).map(fromRow);
  }
  async create(userId: string, alert: NewPriceAlert): Promise<PriceAlert> {
    const { data, error } = await this.client
      .from('price_alerts')
      .insert({ user_id: userId, ...toRow(alert) })
      .select('*')
      .single<AlertRow>();
    check(error);
    return fromRow(data!);
  }
  async update(userId: string, id: string, patch: Partial<NewPriceAlert>): Promise<void> {
    const { error } = await this.client.from('price_alerts').update(toRow(patch)).eq('user_id', userId).eq('id', id);
    check(error);
  }
  async remove(userId: string, id: string): Promise<void> {
    const { error } = await this.client.from('price_alerts').delete().eq('user_id', userId).eq('id', id);
    check(error);
  }
}
