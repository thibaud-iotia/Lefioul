import type { OpeningHours } from './station';

export type OpenStatus =
  | { readonly kind: 'unknown' }
  | { readonly kind: 'always' }
  | { readonly kind: 'open'; readonly closesAt: number }
  | { readonly kind: 'closed'; readonly opensAt: number | null };

/** JS getDay(): 0 = Sunday → API day: 7 = Sunday, 1 = Monday. */
const apiDay = (date: Date) => ((date.getDay() + 6) % 7) + 1;

export function getOpenStatus(hours: OpeningHours | null, now: Date = new Date()): OpenStatus {
  if (!hours) return { kind: 'unknown' };
  if (hours.is24h) return { kind: 'always' };

  const today = hours.days.find((d) => d.day === apiDay(now));
  if (!today) return { kind: 'unknown' };
  if (today.closed) return { kind: 'closed', opensAt: null };

  const minutes = now.getHours() * 60 + now.getMinutes();
  for (const r of today.ranges) {
    // 00:00-00:00 is how the feed encodes "open all day".
    if (r.open === 0 && (r.close === 0 || r.close >= 1439)) return { kind: 'always' };
    if (minutes >= r.open && minutes < r.close) return { kind: 'open', closesAt: r.close };
  }
  const next = today.ranges.find((r) => r.open > minutes);
  return { kind: 'closed', opensAt: next ? next.open : null };
}

export function formatClock(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h}h` : `${h}h${String(m).padStart(2, '0')}`;
}

/** Short label used in cards: "ferme 22h", "24h/24", "fermé". */
export function openStatusLabel(status: OpenStatus): string {
  switch (status.kind) {
    case 'always':
      return '24h/24';
    case 'open':
      return `ferme ${formatClock(status.closesAt)}`;
    case 'closed':
      return status.opensAt !== null ? `ouvre ${formatClock(status.opensAt)}` : 'fermé';
    default:
      return '';
  }
}

export const isOpenNow = (s: OpenStatus) => s.kind === 'open' || s.kind === 'always';
