import type { MultiplayerRng } from "@domino-poker/core/multiplayer";
import { league, leagueReward } from "@domino-poker/shared";

import { pick } from "../random.js";
import { mean, median } from "./numbers.js";

const { clubBotOf, dayPoints, LEAGUE_CONFIG, LEAGUE_LEVELS } = league;

/** What a day of somebody comes to, against one club bot. */
export interface Against {
  /** Own points less those of the bot, on average. */
  readonly ahead: number;
  /** How far single days lay from it, one of them for each day that was played. */
  readonly swings: readonly number[];
}

export interface LeaguePerson {
  /** Finished games in a week. */
  readonly days: number;
  readonly against: Readonly<Record<league.ClubBot, Against>>;
}

export interface LeagueRules {
  readonly base: number;
  readonly levels: readonly league.LeagueLevel[];
}

export const RULES_OF_THE_GAME: LeagueRules = { base: LEAGUE_CONFIG.base, levels: LEAGUE_LEVELS };

/** The level after a week in which one has played: `closeWeek` for somebody with nobody else in the group. */
export function levelAfter(level: number, points: number, levels: readonly league.LeagueLevel[]): number {
  const { up, down } = levels[level - 1]!;
  if (up !== null && points >= up) return level + 1;
  return down !== null && points < down ? level - 1 : level;
}

/** The levels somebody stands on, before the first week and after each. */
export function playWeeks(person: LeaguePerson, { base, levels }: LeagueRules, weeks: number, rng: MultiplayerRng): number[] {
  const stood = [1];
  for (let week = 0; week < weeks; week += 1) {
    const level = stood[week]!;
    const { ahead, swings } = person.against[clubBotOf(level)];
    let points = 0;
    for (let day = 0; day < person.days; day += 1) points += dayPoints(ahead + pick(rng, swings), 0, base);
    stood.push(levelAfter(level, points, levels));
  }
  return stood;
}

export interface LeagueCareer {
  /** Where one mostly stands from the second year on. */
  readonly usualLevel: number;
  /** The levels between which one stands in four weeks of five. */
  readonly from: number;
  readonly to: number;
  /** After so many weeks half of these people had reached 0-0 for the first time; `null`: they had not when the weeks were over. */
  readonly weeksToTop: number | null;
  /** The part of them that had reached it after 150 weeks. */
  readonly topIn150: number;
  /** Weeks of a year on 0-0, from the second year to week 150. */
  readonly weeksOnTop: number;
  /** Coins a week in the same time. */
  readonly coins: number;
}

const YEAR = 52;
const WEEKS = 150;

/** What becomes of `people` like this one, each of them by themselves. */
export function careerOf(person: LeaguePerson, rules: LeagueRules, rng: MultiplayerRng, { people = 2_000, weeks = 10 * YEAR } = {}): LeagueCareer {
  const top = rules.levels.length;
  const careers = Array.from({ length: people }, () => playWeeks(person, rules, weeks, rng));
  const firsts = careers.map((stood) => (stood.includes(top) ? stood.indexOf(top) : Infinity));
  const later = careers.flatMap((stood) => stood.slice(YEAR, WEEKS)).sort((one, other) => one - other);
  const shares = rules.levels.map((_, index) => later.filter((level) => level === index + 1).length / later.length);
  const half = median(firsts);
  const prize = Math.min(person.days, LEAGUE_CONFIG.prizeDays) / LEAGUE_CONFIG.prizeDays;
  return {
    usualLevel: 1 + shares.indexOf(Math.max(...shares)),
    from: later[Math.floor(later.length * 0.1)]!,
    to: later[Math.floor(later.length * 0.9)]!,
    weeksToTop: half === Infinity ? null : half,
    topIn150: firsts.filter((week) => week <= WEEKS).length / people,
    weeksOnTop: YEAR * shares[top - 1]!,
    coins: prize * mean(later.map(leagueReward))
  };
}
