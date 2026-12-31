import type { GameToPlay } from "@domino-poker/core/multiplayer";
import { league, type PublicKey } from "@domino-poker/shared";

import type { RatedGame } from "../storage/OutcomeRecorder.js";

/**
 * What the database keeps of the weekly league (`PostgresLeagueStore`).
 *
 * Every call may be made again, and by two servers at once: each is told what is there by then. A
 * moment is given as `now`, always the one of the request, so that a day and its week never disagree.
 *
 * Secrets: the seed of a group tells its tiles of all seven days and never leaves the store. That of
 * a day and its dealers go only to the table and to the bots that play it, and to the review of a game
 * once the day is over (`pastGame`). The bots' results tell how good the tiles are, so nobody sees those
 * of today before the own game is over.
 */

/** Somebody's place in a week: with whom, and the level they are on for all of it. */
export interface LeaguePlace {
  readonly groupId: string;
  readonly level: number;
}

/** `counting`: the week is not open; one before it has to be closed first, until then nobody's level is known. `gone`: the account is deleted. */
export type Joining = ({ readonly status: "in" } & LeaguePlace) | { readonly status: "counting" | "gone" };

/** What the bots of a day had on the tiles of the group. `server` is the server's own bot, for a club bot that could not be had. */
export type DayBots = Readonly<Partial<Record<(typeof league.MARKED_BOTS)[number] | "server", number>>>;

/** The game of a group on a day. */
export interface LeagueDay {
  readonly groupId: string;
  readonly day: string;
  readonly seed: string;
  /** The seat that deals, for each round. */
  readonly dealers: readonly number[];
}

/** A day that lacks a result of its bots. */
export interface BotDay extends LeagueDay {
  readonly bots: DayBots;
  /** The levels in the group, and those of who has finished the game of this day: by these its bots are waited for. */
  readonly levels: readonly number[];
  readonly finishedLevels: readonly number[];
}

/** Somebody who has finished the game of a day, and what its bots had by then. */
export interface FinishedRun {
  readonly userId: string;
  readonly level: number;
  readonly points: number;
  readonly bots: DayBots;
}

/** A game as it begins. */
export interface RunStart {
  readonly userId: string;
  readonly day: string;
  readonly groupId: string;
  /** Whether the person plays with Lightning, and with Crystal Eye: to the end of the game, whatever they have by then. */
  readonly lightning: boolean;
  readonly eye: boolean;
  readonly startedAt: number;
}

/** How far a game has come. The words of both lists are those of the table. */
export interface RunProgress {
  /** All that was done at the table, by all four seats. */
  readonly actions: readonly string[];
  /** The help the person has used. */
  readonly hints: readonly string[];
}

export type LeagueRun = RunStart &
  RunProgress & {
    /** Goes up with each save. */
    readonly rev: number;
  } & (
    | { readonly state: "playing" }
    /** The day was over first: no points. */
    | { readonly state: "expired" }
    | { readonly state: "finished"; readonly points: number; readonly finishedAt: number }
  );

export type FinishedLeagueRun = Extract<LeagueRun, { readonly state: "finished" }>;

/** A finished game of a day that is over, with all that it takes to play it again. */
export interface PastGame {
  readonly run: FinishedLeagueRun;
  readonly game: LeagueDay;
}

export interface RunSave extends RunProgress {
  readonly userId: string;
  readonly day: string;
  /** Of the run as the caller knows it. */
  readonly rev: number;
  /** Given with the last action: the points of the game. */
  readonly end?: { readonly points: number; readonly at: number };
}

/** A person of a group. The account's id is for the server alone. */
export interface GroupMember {
  readonly userId: string;
  readonly publicKey: PublicKey;
  readonly name: string;
  /** As others are told it (`publicAvatarKey`). */
  readonly avatar: string;
  readonly level: number;
  /** The points of the finished games, by day. Those of today are the own ones only, until the own game is over. */
  readonly days: ReadonlyMap<string, number>;
  /** They have finished the game of today. How it went, `days` tells, once it may. */
  readonly hasPlayedToday: boolean;
}

/** A group as one of its people may see it. */
export interface LeagueGroup {
  readonly members: readonly GroupMember[];
  /** By day: only what is known by now, and nothing of today before the own game is over. */
  readonly bots: ReadonlyMap<string, DayBots>;
}

/** A closed week that an account had begun, as the closing wrote it. */
export interface EndedWeek {
  readonly week: string;
  readonly level: number;
  readonly newLevel: number;
  readonly days: number;
  readonly points: number;
  readonly place: number;
  /** In the own group; without accounts that are deleted. */
  readonly people: number;
  /** The most points of an earlier week; `null`: there was none. */
  readonly bestBefore: number | null;
  /** How many weeks of the account have ended on the highest level. */
  readonly topWeeks: number;
  /** `null`: nothing could move the rating in it. */
  readonly rating: league.RatingWeek | null;
}

/** How an account stands, apart from the week that is open. */
export interface LeagueCareer {
  readonly level: number;
  readonly bestLevel: number;
  /** Weeks in a row without a finished game, as in `LeagueStanding`. */
  readonly away: number;
  /** The last closed week that a page of the account has shown. */
  readonly shownWeek: string | null;
  /** The last closed week that it had begun; `null`: there is none. */
  readonly last: EndedWeek | null;
  /** The closed weeks after `last`, the first first. Without those that could not be played. */
  readonly missed: readonly string[];
}

/** What one account may know of another, or of itself. */
export interface PlayerRecord {
  /** `null`: it has never played. */
  readonly league: { readonly level: number; readonly bestLevel: number } | null;
  /** The latest first, as many as the line of a rating shows. None when the account keeps its statistics to itself and somebody else asks. */
  readonly ratings: readonly league.RatingWeek[];
}

export type Closing =
  /** No week is over that is not closed. */
  | { readonly status: "nothing" }
  /** These days still need a result of the club bot, or of the server's own bot in its place (`saveBots`). */
  | { readonly status: "waits"; readonly days: readonly Pick<LeagueDay, "groupId" | "day">[] }
  /** Levels, places, prizes, ratings and the next week are written. The prizes are not paid yet. */
  | { readonly status: "closed"; readonly week: string };

/** `already`: it had counted before. `waits`: the week it ended in is not open yet, for the one before it is not closed. Nothing was written then. */
export type Counting = "counted" | "already" | "waits";

export interface LeagueStore {
  /** The place in the week of `now`, given with the first call. The very first one of all makes the week too. */
  join(userId: string, now: number): Promise<Joining>;
  /** The game of the group on this day, made with the first call. */
  openDay(groupId: string, day: string): Promise<LeagueDay>;
  /** The game of the account on this day: the one that is there, whatever `start` says, or a new one. */
  openRun(start: RunStart): Promise<LeagueRun>;
  /** The same, but begins none. */
  runOn(userId: string, day: string): Promise<LeagueRun | undefined>;
  /**
   * False when the run is no longer the one of `rev`, or is over: then nothing is written, and the caller's table is not the true one.
   * After an error nobody knows whether it was written: the run is opened again.
   */
  saveRun(save: RunSave): Promise<boolean>;
  /** The finished games of the account, that of today too: the latest first, and nothing of how they went but the points. */
  finishedRuns(userId: string, limit: number): Promise<readonly Pick<FinishedLeagueRun, "day" | "points" | "finishedAt">[]>;
  /** The account's finished game of a day. `undefined` also while that day is not over at `now`: until then others may still play its tiles. */
  pastGame(userId: string, day: string, now: number): Promise<PastGame | undefined>;
  /** Ends the games of the days before today that were not finished. */
  expireRuns(now: number): Promise<void>;
  /** Adds results. One that is there stays, and with that of `server` the day is complete: what a day has once counted never changes. */
  saveBots(groupId: string, day: string, results: DayBots): Promise<void>;
  /** The days of the weeks that are not closed for which a bot has yet to play, the latest first. Without those of `server`: they are complete. */
  daysWithoutBots(): Promise<readonly BotDay[]>;
  /** Who of the group has finished the game of the day. */
  finishedOn(groupId: string, day: string): Promise<readonly FinishedRun[]>;
  /** The group of the account in the week of `now`; `undefined` when it has no place yet. */
  groupOf(userId: string, now: number): Promise<LeagueGroup | undefined>;
  /** `counting`: as for `join`. Who has never played stands on the first level. */
  careerOf(userId: string, now: number): Promise<LeagueCareer | "counting">;
  /** The highest level the account has ever been on, wherever it is now; 0: it has never played. */
  bestLevelOf(userId: string): Promise<number>;
  /** The account has seen this closed week and all before it. A week that is not closed changes nothing, nor does one before the last it has seen. */
  sawWeek(userId: string, week: string): Promise<void>;
  /** `undefined`: no account has this key. `askedBy`: `undefined` for a guest. */
  playerOf(key: PublicKey, askedBy: string | undefined): Promise<PlayerRecord | undefined>;
  /**
   * Moves the ratings of who played in the game: once, however often and by whatever server it is told. When its week is closed by
   * then, it counts in the open one. Accounts that are deleted are left out, and the others are compared without them.
   */
  countGame(game: RatedGame): Promise<Counting>;
  /**
   * The games that ended from `from` to `to` and have not counted, with all their results in the database. None from before the
   * first week of the league.
   */
  uncountedGames(from: number, to: number): Promise<readonly RatedGame[]>;
  /** What the game has moved for the account; `undefined`: nothing, or there was no such game. */
  ratingInGame(userId: string, matchId: string): Promise<league.RatingMove | undefined>;
  /** The league was off from `from` to `to`, or for a part of it: the open weeks of this time could not be played, and nobody falls for them. */
  markOff(from: number, to: number): Promise<void>;
  /** Closes the oldest week that is over: all of it, or nothing. Called again until it says `nothing`. */
  closeWeek(now: number): Promise<Closing>;
  /**
   * Lays prizes of closed weeks ready to be opened, each once, and says whose. So many at a time that nobody waits for
   * it: called again until it names nobody. A purse gets the coins with the opening, and by nothing else.
   */
  payPrizes(now: number): Promise<readonly string[]>;
}

/** The bot whose points the day of somebody on this level is measured by; `undefined` while the result of the club bot is missing. */
export function measuredBy(bots: DayBots | undefined, level: number): league.ClubBot | "server" | undefined {
  const club = league.clubBotOf(level);
  if (bots?.[club] !== undefined) return club;
  return bots?.server === undefined ? undefined : "server";
}

/** What a game brings to the week of somebody on this level; `undefined` while the result of the club bot is missing. */
export function dayScore(own: number, bots: DayBots | undefined, level: number): number | undefined {
  const bot = measuredBy(bots, level);
  if (bot === undefined) return undefined;
  const { base, serverBotBase } = league.LEAGUE_CONFIG;
  return league.dayPoints(own, bots![bot]!, bot === "server" ? serverBotBase : base);
}

/** The game that is played on a day: the same tiles and dealers for the people of the group and for its bots. */
export function gameOf({ day, seed, dealers }: LeagueDay): GameToPlay {
  return { gameId: `league:${day}`, seed, dealers, numberOfRounds: league.LEAGUE_CONFIG.rounds };
}
