import { CRYSTAL_KEEPERS, CRYSTAL_LEVELS, CRYSTAL_SHARE } from "../economy.js";

/** From this level on each one opens a bonus for the whole team, and the income no longer grows. */
export const FIRST_BONUS_LEVEL = 21;

/** What all levels cost together: a crystal never takes more coins. Its last levels may still wait for their days then. */
export const CRYSTAL_PRICE = priceUpTo(CRYSTAL_LEVELS.length);

function priceUpTo(level: number): number {
  return CRYSTAL_LEVELS.slice(0, level).reduce((sum, { price }) => sum + price, 0);
}

/** What a member has to have put in by the time the crystal reaches this level (one of `CRYSTAL_KEEPERS`) to get its trophy. */
export const keeperCoins = (level: number): number => (priceUpTo(level) * CRYSTAL_KEEPERS.percent) / 100;

/**
 * What the crystal pays the bank for one day, in whole coins.
 *
 * @param level the team's level when the day was over; 0: no crystal yet
 * @param active how many of its members finished a game on that day
 */
export function crystalIncome(level: number, active: number): number {
  return active === 0 ? 0 : percentOfIncome(level, CRYSTAL_SHARE.base + CRYSTAL_SHARE.each * active);
}

/** What of a day's income the game of one member has added. `level`: as for `crystalIncome`. */
export function crystalPart(level: number): number {
  return percentOfIncome(level, CRYSTAL_SHARE.each);
}

function percentOfIncome(level: number, percent: number): number {
  if (level === 0) return 0;
  const reached = CRYSTAL_LEVELS[level - 1];
  if (reached === undefined) throw new RangeError("The crystal has no such level.");
  // Percent are multiplied first and every income is a multiple of 100, so nothing is rounded.
  return (reached.income * percent) / 100;
}

/**
 * How far a team's crystal has grown. Coins alone do not bring a level for which the team has not played long enough:
 * they stay invested, and it comes by itself with the days.
 *
 * @param invested all coins the crystal has taken so far
 * @param playedDays days on which anybody of the team finished a game, ever
 */
export function crystalLevel(invested: number, playedDays: number): number {
  let level = 0;
  let coins = invested;
  for (const { price, days } of CRYSTAL_LEVELS) {
    coins -= price;
    if (coins < 0 || playedDays < days) break;
    level += 1;
  }
  return level;
}
