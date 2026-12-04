export const FUEL_TYPES = ['gazole', 'e10', 'sp95', 'sp98', 'gplc', 'e85'] as const;
export type FuelType = (typeof FUEL_TYPES)[number];

export const FUEL_LABELS: Readonly<Record<FuelType, string>> = {
  gazole: 'Gazole',
  e10: 'E10',
  sp95: 'SP95',
  sp98: 'SP98',
  gplc: 'GPL',
  e85: 'E85',
};

export const DEFAULT_FUEL: FuelType = 'gazole';

export function isFuelType(value: unknown): value is FuelType {
  return typeof value === 'string' && (FUEL_TYPES as readonly string[]).includes(value);
}
