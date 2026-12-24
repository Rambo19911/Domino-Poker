import type { BossGamePlacement, BossTicketTier } from "@domino-poker/shared";

/**
 * A boss ticket from its purchase to its end: open, then won or lost for good. The rules
 * alone, for both databases; whoever asks holds the ticket's row while they decide.
 */

/** What stays the same all through. */
interface BoughtTicket {
  /** The buyer's uuid of the purchase: an id is its account's own. */
  readonly id: string;
  readonly tier: BossTicketTier;
}

interface PlayedTicket extends BoughtTicket {
  readonly starts: 1 | 2;
  /** When its last game started (ms). */
  readonly startedAt: number;
}

export type OpenBossTicket = (BoughtTicket & { readonly status: "open"; readonly starts: 0 }) | (PlayedTicket & { readonly status: "open" });

/** Only one that was played can be won or lost. `finishedAt`: when its game was played to the end; without it the ticket was given up, or is older than the record. */
export type SettledBossTicket = PlayedTicket & { readonly status: "won" | "lost"; readonly settledAt: number; readonly finishedAt?: number };

export type BossTicket = OpenBossTicket | SettledBossTicket;

/** What a request makes of a ticket, and what it is told. The same ticket back: nothing changed. */
export interface BossTicketChange<Answer> {
  readonly ticket: BossTicket;
  readonly answer: Answer;
}

/**
 * The browser says who won, so a game that ends sooner than one can be played is not believed.
 * The page lets a bot bid after 0.8 s and play after 1 s, and shows a full trick for 2 s: a
 * round of 7 tricks takes 37.4 s even if the player needs no time, and 20 rounds 12 min 28 s.
 * What is left to 10 minutes is for a page that becomes a little faster.
 */
export const FASTEST_BOSS_GAME_MS = 10 * 60 * 1000;

const settle = ({ id, tier, starts, startedAt }: PlayedTicket, status: "won" | "lost", settledAt: number): SettledBossTicket => ({
  id,
  tier,
  status,
  starts,
  startedAt,
  settledAt
});

/** One game more on the ticket. When both were started it is lost: whoever left twice does not get a third. */
export function startBossTicket(ticket: BossTicket, now: number): BossTicketChange<"started" | "used_up"> {
  if (ticket.status !== "open") return { ticket, answer: "used_up" };
  if (ticket.starts === 2) return { ticket: settle(ticket, "lost", now), answer: "used_up" };
  return { ticket: { id: ticket.id, tier: ticket.tier, status: "open", starts: ticket.starts === 0 ? 1 : 2, startedAt: now }, answer: "started" };
}

/** `settled`: the ticket says how it ended, now or before. */
export function finishBossTicket(ticket: BossTicket, placement: BossGamePlacement, now: number): BossTicketChange<"settled" | "not_started" | "too_soon"> {
  if (ticket.status !== "open") return { ticket, answer: "settled" };
  if (ticket.starts === 0) return { ticket, answer: "not_started" };
  if (now - ticket.startedAt < FASTEST_BOSS_GAME_MS) return { ticket, answer: "too_soon" };
  return { ticket: { ...settle(ticket, placement === 1 ? "won" : "lost", now), finishedAt: now }, answer: "settled" };
}

export type PurchaseRuling =
  /** The uuid bought this ticket before. */
  | { readonly ruling: "already"; readonly ticket: BossTicket }
  /** The uuid bought one of the other tier. */
  | { readonly ruling: "mismatch" }
  /** Another ticket can still be played. */
  | { readonly ruling: "ticket_open" }
  /** `usedUp`: the open ticket that no game can be started on, lost as the new one is sold. */
  | { readonly ruling: "sell"; readonly usedUp: SettledBossTicket | undefined };

/** Whether the account may buy a ticket. `known`: its ticket with the uuid of this request; `open`: its open one. */
export function rulePurchase({ known, open, tier, now }: {
  readonly known: BossTicket | undefined;
  readonly open: OpenBossTicket | undefined;
  readonly tier: BossTicketTier;
  readonly now: number;
}): PurchaseRuling {
  if (known !== undefined) return known.tier === tier ? { ruling: "already", ticket: known } : { ruling: "mismatch" };
  if (open === undefined) return { ruling: "sell", usedUp: undefined };
  return open.starts === 2 ? { ruling: "sell", usedUp: settle(open, "lost", now) } : { ruling: "ticket_open" };
}
