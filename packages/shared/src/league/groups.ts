/**
 * Who plays the week with whom.
 *
 * Which levels share groups is settled when the week before is closed, by how many people played
 * then. The group itself is drawn when somebody begins the week, so no place is kept for who does
 * not come. The people of a group get the same tiles, and somebody with two accounts in one group
 * would see them in advance: so no moment to come may be better than another.
 */
import { LEAGUE_CONFIG } from "./config.js";

/** Neighbouring levels that share their groups. The bands of a week hold each level exactly once. */
export interface Band {
  readonly from: number;
  readonly to: number;
  /** So many people played the week before and stand on these levels now. */
  readonly expected: number;
}

/** A group that is there already: its number in the band, from 0, and the people in it. */
export interface OpenGroup {
  readonly nr: number;
  readonly people: number;
}

/**
 * The bots each group shows between its people, one of them the club bot of each level. They are no
 * people of the group: they take no place, go neither up nor down and get no prize.
 */
export const MARKED_BOTS = ["medium", "hard", "epic"] as const;

/**
 * The bands of a week, from the lowest level to the highest. `players[0]` are those on level 1.
 *
 * Levels with the same club bot are joined until a band has enough people. Those with different
 * ones stay apart, unless one side would be left with hardly anybody.
 */
export function bandsOf(players: readonly number[]): Band[] {
  const levels = players.map((expected, index): Band => ({ from: index + 1, to: index + 1, expected }));
  const below = joinSmall(levels.slice(0, LEAGUE_CONFIG.epicFrom - 1));
  const above = joinSmall(levels.slice(LEAGUE_CONFIG.epicFrom - 1));
  // A side with so few people is one band, so these two tell of the whole side.
  const last = below.pop()!;
  const first = above.shift()!;
  const apart = Math.min(last.expected, first.expected) >= LEAGUE_CONFIG.joinAcrossBelow;
  return [...below, ...(apart ? [last, first] : [join(last, first)]), ...above];
}

/** The band of a level, by its index. */
export function bandOf(bands: readonly Band[], level: number): number {
  return bands.findIndex(({ to }) => level <= to);
}

/**
 * The number of the group for the next person of a band; one that is not there yet is opened.
 *
 * As many groups as the expected people fill are drawn from, from the first person on, and each free
 * place in them is one lot. So the groups fill evenly, and neither the moment nor what somebody sees
 * of their own group tells where the next one goes. Only when all are full one more is opened.
 *
 * `randomInt(below)` gives a whole number from 0 up to, not including, `below`; nobody may be able to guess it.
 */
export function groupFor(band: Band, groups: readonly OpenGroup[], randomInt: (below: number) => number): number {
  const size = LEAGUE_CONFIG.groupSize;
  const count = Math.max(Math.ceil(band.expected / size), ...groups.map(({ nr }) => nr + 1));
  const free = Array<number>(count).fill(size);
  for (const { nr, people } of groups) free[nr] = size - people;
  const places = free.reduce((sum, room) => sum + room, 0);
  if (places === 0) return count;
  let lot = randomInt(places);
  return free.findIndex((room) => (lot -= room) < 0);
}

function joinSmall(levels: readonly Band[]): Band[] {
  const bands: Band[] = [];
  for (const level of levels) {
    const last = bands.at(-1);
    if (last === undefined || isEnough(last)) bands.push(level);
    else bands[bands.length - 1] = join(last, level);
  }
  if (bands.length > 1 && !isEnough(bands.at(-1)!)) {
    const rest = bands.pop()!;
    bands.push(join(bands.pop()!, rest));
  }
  return bands;
}

function isEnough({ expected }: Band): boolean {
  return expected >= LEAGUE_CONFIG.joinBelow;
}

function join(lower: Band, upper: Band): Band {
  return { from: lower.from, to: upper.to, expected: lower.expected + upper.expected };
}
