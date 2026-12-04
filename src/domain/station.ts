import type { FuelType } from './fuel';
import type { Coordinates } from './geo';

export interface FuelPrice {
  readonly fuel: FuelType;
  /** Euros per litre. */
  readonly value: number;
  /** ISO date of last update. */
  readonly updatedAt: string;
}

export interface DayHours {
  /** 1 = Monday … 7 = Sunday (API convention). */
  readonly day: number;
  readonly closed: boolean;
  /** Minutes since midnight. */
  readonly ranges: ReadonlyArray<{ readonly open: number; readonly close: number }>;
}

export interface OpeningHours {
  readonly is24h: boolean;
  readonly days: readonly DayHours[];
}

export interface Station {
  readonly id: string;
  readonly address: string;
  readonly city: string;
  readonly postalCode: string;
  readonly position: Coordinates;
  readonly prices: readonly FuelPrice[];
  readonly services: readonly string[];
  readonly hours: OpeningHours | null;
}

/** Station enriched with data relative to the user (distance). */
export interface StationView extends Station {
  readonly distance: number;
}

export function getPrice(station: Station, fuel: FuelType): FuelPrice | undefined {
  return station.prices.find((p) => p.fuel === fuel);
}

const ABBREVIATIONS: ReadonlyArray<[RegExp, string]> = [
  [/\bavenue\b/i, 'Av.'],
  [/\bboulevard\b/i, 'Bd'],
  [/\broute\b/i, 'Rte'],
  [/\bplace\b/i, 'Pl.'],
  [/\bnationale\b/i, 'Nat.'],
];

/** Short display name: "Paris · Rue Bailleul". The open-data feed has no brand names. */
export function stationTitle(station: Pick<Station, 'address' | 'city'>): string {
  const street = shortAddress(station.address);
  return station.city ? `${capitalize(station.city)} · ${street}` : street;
}

export function shortAddress(address: string): string {
  let s = address.replace(/^[\d\s,/-]+(bis|ter)?\s*/i, '').trim();
  for (const [re, abbr] of ABBREVIATIONS) s = s.replace(re, abbr);
  return capitalize(s || address);
}

function capitalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (_m, sep: string, ch: string) => sep + ch.toUpperCase());
}
