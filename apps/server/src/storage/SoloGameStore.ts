import type { BotLevel } from "@domino-poker/core/classic";

/** What a match against bots is started with. The page plays it, and its plays are checked against this. */
export interface NewSoloGame {
  readonly id: string;
  readonly userId: string;
  /** The name of the game's rules, such as `classic`. Who starts a game says which there are. */
  readonly rules: string;
  /** Of the deals. */
  readonly seed: string;
  readonly target: number;
  readonly level: BotLevel;
}

export interface SoloGame extends NewSoloGame {
  readonly startedAt: number;
  /** The player's place, 1 to 4, and when it was reached; nothing while the game is open. */
  readonly finished?: { readonly place: number; readonly at: number };
}

/** Each account's matches against bots (migration 0032). */
export interface SoloGameStore {
  /** Also removes the account's open games that are too old or too many, all in one transaction. A finished one stays. */
  startSoloGame(game: NewSoloGame, now: number): Promise<void>;
  /** `undefined`: the account has none with this id. */
  findSoloGame(userId: string, id: string): Promise<SoloGame | undefined>;
  /** Answers the game as it then is: one that was finished before keeps its place and time. `undefined`: the account has none with this id. */
  finishSoloGame(userId: string, id: string, place: number, now: number): Promise<SoloGame | undefined>;
}

export function isSoloGameStore(value: unknown): value is SoloGameStore {
  return typeof value === "object" && value !== null && typeof (value as SoloGameStore).startSoloGame === "function";
}

/** With the new one an account has at most three open. */
const OPEN_KEPT = 2;
/** Nobody is still playing one that is older. */
const OPEN_FOR_MS = 6 * 3_600_000;

/** Runs before a game is added. Parameters: `removalOf`. */
export function removeOpenSoloGamesSql(parameter: "$" | "?"): string {
  const open = `user_id = ${parameter}1 AND finished_at IS NULL`;
  return `DELETE FROM solo_games WHERE ${open} AND (started_at < ${parameter}2
    OR id NOT IN (SELECT id FROM solo_games WHERE ${open} ORDER BY started_at DESC, id DESC LIMIT ${OPEN_KEPT}))`;
}

export function removalOf({ userId }: NewSoloGame, now: number): [string, number] {
  return [userId, now - OPEN_FOR_MS];
}

/** Parameters: `columnsOf`. */
export function addSoloGameSql(parameter: "$" | "?"): string {
  const values = [1, 2, 3, 4, 5, 6, 7].map((n) => `${parameter}${n}`).join(", ");
  return `INSERT INTO solo_games (id, user_id, rules, seed, target, level, started_at) VALUES (${values})`;
}

export function columnsOf(game: NewSoloGame, now: number): [string, string, string, string, number, string, number] {
  return [game.id, game.userId, game.rules, game.seed, game.target, game.level, now];
}

/** Parameters: the account, the game. */
export function findSoloGameSql(parameter: "$" | "?"): string {
  return `SELECT id, user_id, rules, seed, target, level, started_at, finished_at, place FROM solo_games WHERE user_id = ${parameter}1 AND id = ${parameter}2`;
}

/** Changes nothing in a finished game. Parameters: the account, the game, the place, when. */
export function finishSoloGameSql(parameter: "$" | "?"): string {
  return `UPDATE solo_games SET place = ${parameter}3, finished_at = ${parameter}4 WHERE user_id = ${parameter}1 AND id = ${parameter}2 AND finished_at IS NULL`;
}

/** A row as either database gives it: the table's checks keep every other mix out. PostgreSQL gives a time as text. */
export type SoloGameRow = {
  readonly id: string;
  readonly user_id: string;
  readonly rules: string;
  readonly seed: string;
  readonly target: number;
  readonly level: BotLevel;
  readonly started_at: number | string;
} & ({ readonly finished_at: null; readonly place: null } | { readonly finished_at: number | string; readonly place: number });

export function rowToSoloGame({ id, user_id: userId, rules, seed, target, level, started_at, finished_at, place }: SoloGameRow): SoloGame {
  const game = { id, userId, rules, seed, target, level, startedAt: Number(started_at) };
  return place === null ? game : { ...game, finished: { place, at: Number(finished_at) } };
}
