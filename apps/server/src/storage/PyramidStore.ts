import { publicAvatarKey, PYRAMID_CLEAR_COINS, type PublicKey, type PyramidRow } from "@domino-poker/shared";

import type { ApplyLedgerResult, LedgerRow } from "./CoinStore.js";

/** The Daily Pyramid of one UTC day, the same for everyone. */
export interface PyramidDayRecord {
  /** `yyyymmdd` */
  readonly day: string;
  /** Never leaves the server. */
  readonly seed: string;
  /** 28 tile keys joined by spaces. */
  readonly deal: string;
  /** The fewest parks it can be cleared with. */
  readonly par: number;
  readonly createdAt: number;
}

/** What an account cleared a day's pyramid with. */
export interface PyramidResult {
  readonly parks: number;
  /** As the browser says. Only the player is shown it. */
  readonly undos: number;
  /** The accepted moves joined by spaces. Never leave the server. */
  readonly moves: string;
}

/** An account's one try at a day: its clock runs from the first look at the deal. */
export interface PyramidRun {
  readonly userId: string;
  readonly day: string;
  readonly startedAt: number;
  /** Nothing while the run is open. */
  readonly cleared?: PyramidResult & { readonly at: number };
}

export interface PyramidSettlement extends PyramidResult {
  readonly userId: string;
  readonly day: string;
  /** The id of the ledger's row, if one is written. */
  readonly ledgerId: string;
  readonly now: number;
}

/** `coins`: what this call paid, nothing for a run that was settled before. */
export interface SettledPyramidRun {
  readonly run: PyramidRun;
  readonly coins: number;
  readonly balance: number;
}

/** A row of the day's list before it is known what the player wears. `userId` never leaves the server. */
export type PyramidListEntry = Omit<PyramidRow, "loadout"> & { readonly userId: string };

/** The Daily Pyramid's days and each account's run of a day (migration 0033). */
export interface PyramidStore {
  /** Answers the day as it is kept: of two that are made at the same moment, both callers get the first. */
  ensurePyramidDay(day: PyramidDayRecord): Promise<PyramidDayRecord>;
  findPyramidDay(day: string): Promise<PyramidDayRecord | undefined>;
  /** Starts the clock once: a run that is there already is answered as it is. The day must be there. */
  openPyramidRun(userId: string, day: string, now: number): Promise<PyramidRun>;
  findPyramidRun(userId: string, day: string): Promise<PyramidRun | undefined>;
  /**
   * Writes down the result and pays `PYRAMID_CLEAR_COINS` in one transaction: both or neither.
   * Asked again, also at the same moment, it changes nothing and answers the first result.
   * `undefined`: the account has not opened that day.
   */
  settlePyramidRun(settlement: PyramidSettlement): Promise<SettledPyramidRun | undefined>;
  /** The best cleared runs of a day, the first place first. */
  listPyramidTop(day: string, limit: number): Promise<readonly PyramidListEntry[]>;
  /** The account's place among all that cleared the day. `undefined`: it has not. */
  pyramidPlace(userId: string, day: string): Promise<number | undefined>;
}

export function isPyramidStore(value: unknown): value is PyramidStore {
  return typeof value === "object" && value !== null && typeof (value as PyramidStore).ensurePyramidDay === "function";
}

/** Keeps a day that is there. Parameters: `dayColumns`. */
export function addPyramidDaySql(parameter: "$" | "?"): string {
  const values = [1, 2, 3, 4, 5].map((n) => `${parameter}${n}`).join(", ");
  return `INSERT INTO pyramid_days (day, seed, deal, par, created_at) VALUES (${values}) ON CONFLICT (day) DO NOTHING`;
}

export function dayColumns({ day, seed, deal, par, createdAt }: PyramidDayRecord): [string, string, string, number, number] {
  return [day, seed, deal, par, createdAt];
}

/** Parameters: the day. */
export function findPyramidDaySql(parameter: "$" | "?"): string {
  return `SELECT day, seed, deal, par, created_at FROM pyramid_days WHERE day = ${parameter}1`;
}

/** A row as either database gives it. PostgreSQL gives a time as text. */
export interface PyramidDayRow {
  readonly day: string;
  readonly seed: string;
  readonly deal: string;
  readonly par: number;
  readonly created_at: number | string;
}

export function rowToPyramidDay({ created_at, ...day }: PyramidDayRow): PyramidDayRecord {
  return { ...day, createdAt: Number(created_at) };
}

const RUN_COLUMNS = "user_id, day, started_at, finished_at, parks, undos, moves";

/** Always answers a row: that of a run that is there comes back as it was. Parameters: the account, the day, when. */
export function openPyramidRunSql(parameter: "$" | "?"): string {
  return `INSERT INTO pyramid_runs (user_id, day, started_at) VALUES (${parameter}1, ${parameter}2, ${parameter}3)
    ON CONFLICT (user_id, day) DO UPDATE SET started_at = pyramid_runs.started_at RETURNING ${RUN_COLUMNS}`;
}

/** Parameters: the account, the day. */
export function findPyramidRunSql(parameter: "$" | "?"): string {
  return `SELECT ${RUN_COLUMNS} FROM pyramid_runs WHERE user_id = ${parameter}1 AND day = ${parameter}2`;
}

/** Changes nothing in a cleared run. Parameters: `resultColumns`. */
export function clearPyramidRunSql(parameter: "$" | "?"): string {
  return `UPDATE pyramid_runs SET finished_at = ${parameter}3, parks = ${parameter}4, undos = ${parameter}5, moves = ${parameter}6
    WHERE user_id = ${parameter}1 AND day = ${parameter}2 AND finished_at IS NULL`;
}

export function resultColumns({ userId, day, now, parks, undos, moves }: PyramidSettlement): [string, string, number, number, number, string] {
  return [userId, day, now, parks, undos, moves];
}

/** A row as either database gives it: a run is written to only when it is opened and when it is cleared. */
export type PyramidRunRow = { readonly user_id: string; readonly day: string; readonly started_at: number | string } & (
  | { readonly finished_at: null }
  | { readonly finished_at: number | string; readonly parks: number; readonly undos: number; readonly moves: string }
);

export function rowToPyramidRun(row: PyramidRunRow): PyramidRun {
  const run = { userId: row.user_id, day: row.day, startedAt: Number(row.started_at) };
  if (row.finished_at === null) return run;
  return { ...run, cleared: { at: Number(row.finished_at), parks: row.parks, undos: row.undos, moves: row.moves } };
}

/** The ledger's row of a cleared day. */
export function clearingEntry({ ledgerId, userId, day, now }: PyramidSettlement): LedgerRow {
  return { id: ledgerId, userId, delta: PYRAMID_CLEAR_COINS, reason: "pyramid_reward", ref: `pyramid:${day}`, now };
}

/** What a settlement is answered with. `undefined` must be rolled back: the coins have no run they are for. */
export function settledRun(run: PyramidRun | undefined, paid: ApplyLedgerResult): SettledPyramidRun | undefined {
  return run && paid.ok ? { run, coins: paid.applied ? PYRAMID_CLEAR_COINS : 0, balance: paid.balance } : undefined;
}

/** Every cleared run of the day with its place. The list and an account's own place are both read from this. */
function placesSql(day: string): string {
  return `SELECT r.user_id, u.public_key, u.username, u.avatar, u.updated_at AS avatar_version, r.parks, r.finished_at - r.started_at AS time_ms,
      ROW_NUMBER() OVER (ORDER BY r.parks, r.finished_at - r.started_at, r.finished_at, u.public_key) AS place
    FROM pyramid_runs r JOIN users u ON u.id = r.user_id WHERE r.day = ${day} AND r.finished_at IS NOT NULL`;
}

/** Parameters: the day, how many. */
export function pyramidTopSql(parameter: "$" | "?"): string {
  return `SELECT * FROM (${placesSql(`${parameter}1`)}) AS places ORDER BY place LIMIT ${parameter}2`;
}

/** Parameters: the day, the account. */
export function pyramidPlaceSql(parameter: "$" | "?"): string {
  return `SELECT place FROM (${placesSql(`${parameter}1`)}) AS places WHERE user_id = ${parameter}2`;
}

export interface PyramidPlaceRow {
  readonly user_id: string;
  readonly public_key: string | null;
  readonly username: string;
  readonly avatar: string;
  readonly avatar_version: number | string;
  readonly parks: number;
  readonly time_ms: number | string;
  readonly place: number | string;
}

export function rowToPyramidEntry(row: PyramidPlaceRow, publicKey: PublicKey): PyramidListEntry {
  return {
    userId: row.user_id,
    place: Number(row.place),
    publicKey,
    username: row.username,
    avatar: publicAvatarKey(publicKey, row.avatar, Number(row.avatar_version)),
    parks: row.parks,
    timeMs: Number(row.time_ms)
  };
}
