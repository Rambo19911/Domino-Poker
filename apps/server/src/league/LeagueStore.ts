import { league, type PublicKey } from "@domino-poker/shared";

/**
 * What the database keeps of the weekly league (`PostgresLeagueStore`).
 *
 * Every call may be made again, and by two servers at once: each is told what is there by then. A
 * moment is given as `now`, always the one of the request, so that a day and its week never disagree.
 *
 * Secrets: the seed of a group tells its tiles of all seven days and never leaves the store. That of
 * a day and its dealers go only to the table and to the bots that play it. The bots' results tell how
 * good the tiles are, so nobody sees those of today before the own game is over.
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
}

/** A group as one of its people may see it. */
export interface LeagueGroup {
  readonly members: readonly GroupMember[];
  /** By day: only what is known by now, and nothing of today before the own game is over. */
  readonly bots: ReadonlyMap<string, DayBots>;
}

export type Closing =
  /** No week is over that is not closed. */
  | { readonly status: "nothing" }
  /** These days still need a result of the club bot, or of the server's own bot in its place (`saveBots`). */
  | { readonly status: "waits"; readonly days: readonly Pick<LeagueDay, "groupId" | "day">[] }
  /** Levels, places, prizes, ratings and the next week are written. The prizes are not paid yet. */
  | { readonly status: "closed"; readonly week: string };

export interface LeagueStore {
  /** The place in the week of `now`, given with the first call. The very first one of all makes the week too. */
  join(userId: string, now: number): Promise<Joining>;
  /** The game of the group on this day, made with the first call. */
  openDay(groupId: string, day: string): Promise<LeagueDay>;
  /** The game of the account on this day: the one that is there, whatever `start` says, or a new one. */
  openRun(start: RunStart): Promise<LeagueRun>;
  /**
   * False when the run is no longer the one of `rev`, or is over: then nothing is written, and the caller's table is not the true one.
   * After an error nobody knows whether it was written: the run is opened again.
   */
  saveRun(save: RunSave): Promise<boolean>;
  /** Ends the games of the days before today that were not finished. */
  expireRuns(now: number): Promise<void>;
  /** Adds results. One that is there stays, and with that of `server` the day is complete: what a day has once counted never changes. */
  saveBots(groupId: string, day: string, results: DayBots): Promise<void>;
  /** The group of the account in the week of `now`; `undefined` when it has no place yet. */
  groupOf(userId: string, now: number): Promise<LeagueGroup | undefined>;
  /** Closes the oldest week that is over: all of it, or nothing. Called again until it says `nothing`. */
  closeWeek(now: number): Promise<Closing>;
}

/** What a game brings to the week of somebody on this level; `undefined` while the result of the club bot is missing. */
export function dayScore(own: number, bots: DayBots | undefined, level: number): number | undefined {
  const club = bots?.[league.clubBotOf(level)];
  if (club !== undefined) return league.dayPoints(own, club, league.LEAGUE_CONFIG.base);
  return bots?.server === undefined ? undefined : league.dayPoints(own, bots.server, league.LEAGUE_CONFIG.serverBotBase);
}
