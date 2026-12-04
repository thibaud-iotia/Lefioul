/** "1,72" — prices shown with 2 decimals and a French comma, as in the mockups. */
export function formatPrice(value: number, withUnit = false): string {
  const s = value.toFixed(2).replace('.', ',');
  return withUnit ? `${s} €` : s;
}

/** Price delta in cents: "−6 c" / "+3 c". */
export function formatCentsDelta(delta: number): string {
  const cents = Math.round(delta * 100);
  if (cents === 0) return 'même prix';
  return `${cents < 0 ? '−' : '+'}${Math.abs(cents)} c`;
}

/** "il y a 2 h", "il y a 5 min", "il y a 3 j". */
export function formatRelativeTime(iso: string, now: Date = new Date()): string {
  const diff = Math.max(0, now.getTime() - new Date(iso).getTime());
  const min = Math.round(diff / 60_000);
  if (min < 1) return "à l'instant";
  if (min < 60) return `il y a ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `il y a ${h} h`;
  return `il y a ${Math.round(h / 24)} j`;
}
