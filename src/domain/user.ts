import { DEFAULT_FUEL, type FuelType } from './fuel';

export type ThemePreference = 'system' | 'light' | 'dark';

export interface UserPreferences {
  readonly fuel: FuelType;
  readonly radiusKm: number;
  readonly theme: ThemePreference;
  readonly onboarded: boolean;
}

export const RADIUS_OPTIONS_KM = [2, 5, 10, 20] as const;

export const DEFAULT_PREFERENCES: UserPreferences = {
  fuel: DEFAULT_FUEL,
  radiusKm: 10,
  theme: 'system',
  onboarded: false,
};

export interface UserProfile {
  readonly id: string;
  readonly email: string;
  readonly displayName: string;
}

export interface PriceAlert {
  readonly id: string;
  /** null = any station within `radiusKm`. */
  readonly stationId: string | null;
  readonly stationLabel: string;
  readonly fuel: FuelType;
  readonly threshold: number;
  readonly radiusKm: number | null;
  readonly enabled: boolean;
}

export type NewPriceAlert = Omit<PriceAlert, 'id'>;
