import { CRYSTAL_LEVELS, CRYSTAL_SHARE } from "../economy.js";

/** From this level on each one opens a bonus for the whole team, and the income no longer grows. */
export const FIRST_BONUS_LEVEL = 21;

/**
 * What the crystal pays the bank for one day, in whole coins.
 *
 * @param level the team's level when the day was over; 0: no crystal yet
 * @param active how many of its members finished a game on that day
 */
export function crystalIncome(level: number, active: number): number {
  if (level === 0 || active === 0) return 0;
  const reached = CRYSTAL_LEVELS[level - 1];
  if (reached === undefined) throw new RangeError("The crystal has no such level.");
  // Percent are multiplied first and every income is a multiple of 100, so nothing is rounded.
  return (reached.income * (CRYSTAL_SHARE.base + CRYSTAL_SHARE.each * active)) / 100;
}
