import type { WheelSpin, WheelStop } from "@domino-poker/shared";

import type { ApplyLedgerResult, LedgerRow } from "./CoinStore.js";

/** A spin the server drew and wants to pay. `coins` is what its stops pay. */
export interface DrawnWheelSpin extends WheelSpin {
  readonly userId: string;
  /** The UTC day it was earned on, `yyyymmdd`. `null`: a golden spin, which belongs to no day. */
  readonly day: string | null;
  /** The id of the ledger's row, if one is written. */
  readonly ledgerId: string;
}

/** `spin` is the one that is kept, which need not be the one that was sent. */
export interface SettledWheelSpin {
  readonly spin: WheelSpin;
  readonly balance: number;
}

/** The Daily Wheel's spins (migration 0034). */
export interface WheelStore {
  /**
   * Writes down the spin and pays its coins in one transaction: both or neither.
   * If the account has a spin with this ref, also from the same moment, nothing changes and that one is answered.
   */
  settleWheelSpin(spin: DrawnWheelSpin, now: number): Promise<SettledWheelSpin>;
  findWheelSpin(userId: string, ref: string): Promise<WheelSpin | undefined>;
  /** The account's ordinary spins of a day, by their number. */
  listWheelSpins(userId: string, day: string): Promise<readonly WheelSpin[]>;
  /** On how many days the account has used an ordinary spin. */
  wheelDays(userId: string): Promise<number>;
  goldenSpinsUsed(userId: string): Promise<number>;
}

export function isWheelStore(value: unknown): value is WheelStore {
  return typeof value === "object" && value !== null && typeof (value as WheelStore).settleWheelSpin === "function";
}

const SPIN_COLUMNS = "ref, stops, coins";

/** Always answers a row: that of a ref that is there comes back as it was. Parameters: `spinColumns`. */
export function keepWheelSpinSql(parameter: "$" | "?"): string {
  const values = [1, 2, 3, 4, 5, 6].map((n) => `${parameter}${n}`).join(", ");
  return `INSERT INTO wheel_spins (user_id, ref, day, stops, coins, created_at) VALUES (${values})
    ON CONFLICT (user_id, ref) DO UPDATE SET ref = wheel_spins.ref RETURNING ${SPIN_COLUMNS}`;
}

export function spinColumns({ userId, ref, day, stops, coins }: DrawnWheelSpin, now: number): [string, string, string | null, string, number, number] {
  return [userId, ref, day, JSON.stringify(stops), coins, now];
}

/** Parameters: the account, the ref. */
export function findWheelSpinSql(parameter: "$" | "?"): string {
  return `SELECT ${SPIN_COLUMNS} FROM wheel_spins WHERE user_id = ${parameter}1 AND ref = ${parameter}2`;
}

/** Parameters: the account, the day. */
export function listWheelSpinsSql(parameter: "$" | "?"): string {
  return `SELECT ${SPIN_COLUMNS} FROM wheel_spins WHERE user_id = ${parameter}1 AND day = ${parameter}2 ORDER BY ref`;
}

/** Parameters: the account. */
export function wheelDaysSql(parameter: "$" | "?"): string {
  return `SELECT COUNT(DISTINCT day) AS total FROM wheel_spins WHERE user_id = ${parameter}1`;
}

/** Parameters: the account. */
export function goldenSpinsUsedSql(parameter: "$" | "?"): string {
  return `SELECT COUNT(*) AS total FROM wheel_spins WHERE user_id = ${parameter}1 AND day IS NULL`;
}

/** A count as either database gives it. PostgreSQL gives it as text. */
export interface WheelCountRow {
  readonly total: number | string;
}

export interface WheelSpinRow {
  readonly ref: string;
  readonly stops: string;
  readonly coins: number;
}

export function rowToWheelSpin({ ref, stops, coins }: WheelSpinRow): WheelSpin {
  return { ref, stops: JSON.parse(stops) as readonly WheelStop[], coins };
}

/** The ledger's row for the spin that is kept. */
export function prizeEntry({ ledgerId, userId }: DrawnWheelSpin, kept: WheelSpin, now: number): LedgerRow {
  return { id: ledgerId, userId, delta: kept.coins, reason: "wheel_prize", ref: kept.ref, now };
}

/** Throwing takes the transaction back: no spin may be kept that was not paid. */
export function settledSpin(spin: WheelSpin, paid: ApplyLedgerResult): SettledWheelSpin {
  if (!paid.ok) throw new Error(`The ledger did not take the credit of ${spin.ref}.`);
  return { spin, balance: paid.balance };
}
