import type { BossTicketTier } from "@domino-poker/shared";

import type { BossTicket, BossTicketChange, OpenBossTicket } from "../sp/bossTicket.js";
import type { SpendRecord } from "./CoinStore.js";

/** The spend a boss ticket is bought with. Its uuid becomes the ticket's id. */
export interface BossTicketPurchase extends SpendRecord {
  readonly kind: "boss_ticket";
  readonly item: BossTicketTier;
}

/**
 * What became of a purchase. Only `paid` took coins, and only this once: `already` is the ticket
 * the uuid bought before, as it is now. After any other nothing has changed.
 */
export type BuyBossTicketResult =
  | { readonly status: "paid" | "already"; readonly ticket: BossTicket; readonly balance: number }
  /** `mismatch`: the account used the uuid before, for something else. */
  | { readonly status: "mismatch" | "ticket_open" | "insufficient_coins" };

/** Each account's boss tickets (migrations 0030 and 0031). The rules are in `sp/bossTicket.ts`. */
export interface BossTicketStore {
  /** Takes the price and makes the ticket in one transaction: both or neither, also when asked twice at the same moment. */
  buyBossTicket(purchase: BossTicketPurchase): Promise<BuyBossTicketResult>;
  /** Holds the account's ticket while `change` decides what becomes of it. `undefined`: the account has none with this id. */
  changeBossTicket<Answer>(userId: string, id: string, change: (ticket: BossTicket) => BossTicketChange<Answer>): Promise<Answer | undefined>;
  /** The one that is neither won nor lost. */
  openBossTicket(userId: string): Promise<OpenBossTicket | undefined>;
  wonBossTickets(userId: string): Promise<Readonly<Record<BossTicketTier, number>>>;
}

export function isBossTicketStore(value: unknown): value is BossTicketStore {
  return typeof value === "object" && value !== null && typeof (value as BossTicketStore).buyBossTicket === "function";
}

export const BOSS_TICKET_COLUMNS = "id, tier, status, starts, started_at, settled_at, finished_at";

/** A row as either database gives it: the table's checks keep every other mix of these out. PostgreSQL gives a time as text. */
export type BossTicketRow = { readonly id: string; readonly tier: BossTicketTier } & (
  | { readonly status: "open"; readonly starts: 0 }
  | { readonly status: "open"; readonly starts: 1 | 2; readonly started_at: number | string }
  | { readonly status: "won" | "lost"; readonly starts: 1 | 2; readonly started_at: number | string; readonly settled_at: number | string; readonly finished_at: number | string | null }
);

export function rowToBossTicket(row: BossTicketRow): BossTicket {
  const { id, tier } = row;
  if (row.starts === 0) return { id, tier, status: "open", starts: 0 };
  const played = { id, tier, starts: row.starts, startedAt: Number(row.started_at) };
  if (row.status === "open") return { ...played, status: "open" };
  const settled = { ...played, status: row.status, settledAt: Number(row.settled_at) };
  return row.finished_at === null ? settled : { ...settled, finishedAt: Number(row.finished_at) };
}

/** The columns of a ticket that change: status, starts, started_at, settled_at, finished_at. */
export function changingColumns(ticket: BossTicket): readonly [string, number, number | null, number | null, number | null] {
  const settled = ticket.status === "open" ? undefined : ticket;
  return [ticket.status, ticket.starts, "startedAt" in ticket ? ticket.startedAt : null, settled?.settledAt ?? null, settled?.finishedAt ?? null];
}

/** How many of each tier, from one row for every tier there is any of. */
export function countByTier(rows: readonly { readonly tier: BossTicketTier; readonly won: number | string }[]): Readonly<Record<BossTicketTier, number>> {
  const count = (tier: BossTicketTier): number => Number(rows.find((row) => row.tier === tier)?.won ?? 0);
  return { silver: count("silver"), obsidian: count("obsidian") };
}
