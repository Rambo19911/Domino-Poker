import { z } from "zod";

/**
 * Boss tickets: one game against the three bosses, paid for in coins and played for
 * boss points. The points bring a trophy and titles, and never coins. One list for the
 * server, which takes the price and gives the points, and for the page that shows them.
 */

/** Every ticket: its price in coins, and the points of a 1st place. No other place gives any. */
export const BOSS_TICKETS = {
  silver: { price: 25_000, points: 1 },
  /** All three bosses attack the player. */
  obsidian: { price: 100_000, points: 5 }
} as const;

export type BossTicketTier = keyof typeof BOSS_TICKETS;

/** How long the game of any ticket is. */
export const BOSS_TICKET_ROUNDS = 20;

/** How many games may be started on one ticket: a game that was left may be played anew once. */
export const BOSS_TICKET_STARTS = 2;

/** The points of the tickets won. */
export function bossPoints(won: Readonly<Record<BossTicketTier, number>>): number {
  return won.silver * BOSS_TICKETS.silver.points + won.obsidian * BOSS_TICKETS.obsidian.points;
}

/** The titles of boss points, the first one first. */
export const BOSS_TITLES = [
  { id: "reward.title.boss-challenger", name: "Boss Challenger", points: 1 },
  { id: "reward.title.boss-hunter", name: "Boss Hunter", points: 10 },
  { id: "reward.title.boss-slayer", name: "Boss Slayer", points: 50 }
] as const;

/** The buyer's own name for this one ticket: the same request sent again carries the same one, and is paid for once. */
const uuid = z.uuid().toLowerCase();

/** The body of `POST /sp/boss-ticket/buy`. The uuid is the ticket's id from then on. */
export const buyBossTicketSchema = z.object({ tier: z.enum(["silver", "obsidian"]), uuid });

/** The body of `POST /sp/boss-ticket/start`. */
export const startBossTicketSchema = z.object({ ticketId: uuid });

/** The body of `POST /sp/boss-ticket/finish`. */
export const finishBossTicketSchema = z.object({
  ticketId: uuid,
  placement: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)])
});

export type BossGamePlacement = z.infer<typeof finishBossTicketSchema>["placement"];

export interface BossTicketView {
  readonly id: string;
  readonly tier: BossTicketTier;
  readonly status: "open" | "won" | "lost";
  /** Games started on it. An open one with `BOSS_TICKET_STARTS` can only be finished, or make room for a new one. */
  readonly starts: number;
}

/** `GET /sp/boss-ticket`. */
export interface BossTicketsAnswer {
  readonly open: Omit<BossTicketView, "status"> | null;
  readonly points: number;
}

/** `POST /sp/boss-ticket/buy`: the ticket as it is now, which for a repeated request may be settled. */
export interface BossTicketBoughtAnswer {
  readonly ticket: BossTicketView;
  readonly balance: number;
}

/** `POST /sp/boss-ticket/start`. */
export interface BossTicketStartedAnswer {
  readonly ticket: BossTicketView;
}

/** `POST /sp/boss-ticket/finish`. */
export interface BossTicketFinishedAnswer {
  readonly status: "won" | "lost";
  readonly pointsAwarded: number;
  /** All the player's points. */
  readonly points: number;
}

/** Why a request about a ticket was refused, as `error` says it. */
export type BossTicketRefusal =
  | "insufficient_coins"
  | "ticket_open"
  | "ticket_mismatch"
  | "unknown_ticket"
  | "ticket_used_up"
  | "ticket_not_started"
  | "finished_too_soon";
