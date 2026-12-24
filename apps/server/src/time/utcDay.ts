export const DAY_MS = 86_400_000;

/** Where the UTC day of this moment begins (ms). */
export function utcDayStart(ms: number): number {
  return Math.floor(ms / DAY_MS) * DAY_MS;
}

/** The UTC day of this moment as `yyyymmdd`. Ledger refs are made of it, so it never changes its form. */
export function utcDayKey(ms: number): string {
  const d = new Date(utcDayStart(ms));
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${d.getUTCFullYear()}${mm}${dd}`;
}

/** Where the day of a key of `utcDayKey` begins (ms). */
export function dayStartOf(key: string): number {
  return Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8)));
}
