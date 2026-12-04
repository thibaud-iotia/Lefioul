import type { FuelType } from '../../domain/fuel';
import type { Station } from '../../domain/station';
import type { KeyValueStore, PriceHistoryPoint, PriceHistoryStore } from '../../ports';

type History = Record<string, PriceHistoryPoint[]>;

const MAX_DAYS = 30;
const KEY = 'price-history';

/**
 * The live feed only exposes current prices, so we build a 30-day history
 * from the prices observed on this device (one point per station/fuel/day).
 */
export class LocalPriceHistoryStore implements PriceHistoryStore {
  private cache: History | undefined;

  constructor(private readonly store: KeyValueStore) {}

  record(stations: readonly Station[]): void {
    const history = this.load();
    let changed = false;
    for (const s of stations) {
      for (const p of s.prices) {
        const key = `${s.id}:${p.fuel}`;
        const day = p.updatedAt.slice(0, 10);
        const points = history[key] ?? [];
        const last = points[points.length - 1];
        if (last?.date === day) {
          if (last.value !== p.value) {
            points[points.length - 1] = { date: day, value: p.value };
            changed = true;
          }
        } else if (!last || last.date < day) {
          points.push({ date: day, value: p.value });
          if (points.length > MAX_DAYS) points.splice(0, points.length - MAX_DAYS);
          changed = true;
        }
        history[key] = points;
      }
    }
    if (changed) this.store.set(KEY, history);
  }

  get(stationId: string, fuel: FuelType): PriceHistoryPoint[] {
    return this.load()[`${stationId}:${fuel}`] ?? [];
  }

  private load(): History {
    this.cache ??= this.store.get<History>(KEY) ?? {};
    return this.cache;
  }
}
