import { getPrice, type StationView } from './station';
import type { PriceAlert } from './user';

export interface TriggeredAlert {
  readonly alert: PriceAlert;
  readonly station: StationView;
  readonly price: number;
}

/** Pure evaluation of the user's enabled alerts against currently loaded stations. */
export function evaluateAlerts(alerts: readonly PriceAlert[], stations: readonly StationView[]): TriggeredAlert[] {
  const triggered: TriggeredAlert[] = [];
  for (const alert of alerts) {
    if (!alert.enabled) continue;
    const candidates = alert.stationId
      ? stations.filter((s) => s.id === alert.stationId)
      : stations.filter((s) => alert.radiusKm === null || s.distance <= alert.radiusKm * 1000);
    let best: TriggeredAlert | undefined;
    for (const station of candidates) {
      const price = getPrice(station, alert.fuel)?.value;
      if (price !== undefined && price <= alert.threshold && (!best || price < best.price)) {
        best = { alert, station, price };
      }
    }
    if (best) triggered.push(best);
  }
  return triggered;
}
