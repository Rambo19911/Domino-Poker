/**
 * The days and weeks of the league, all in UTC.
 *
 * Both are kept and shown by these names, so they never change their form. The later one is
 * the greater text.
 */
const DAY_MS = 86_400_000;

/** The day of a moment, as `yyyymmdd`. */
export function dayOf(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10).replaceAll("-", "");
}

/** The week of a moment, Monday to Sunday, by the day of its Monday: the name the weekly tasks have in the ledger. */
export function weekOf(ms: number): string {
  const daysSinceMonday = (new Date(ms).getUTCDay() + 6) % 7;
  return dayOf(ms - daysSinceMonday * DAY_MS);
}
