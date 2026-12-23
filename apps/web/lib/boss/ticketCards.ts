import { BOSS_TICKET_STARTS, BOSS_TICKETS, BOSS_TITLES, type BossTicketTier } from "@domino-poker/shared";

import type { TicketList } from "./ticketStore";

/** What the arena says of each ticket, and what the player can do with it now. */

export const TICKET_TIERS = Object.keys(BOSS_TICKETS) as readonly BossTicketTier[];

export type TicketAction =
  | { readonly kind: "signIn" }
  /** `lastStart`: its first game was left. */
  | { readonly kind: "play"; readonly lastStart: boolean }
  /** `closesOld`: the open ticket is used up, and ends as this one is sold. */
  | { readonly kind: "buy"; readonly closesOld: boolean }
  | { readonly kind: "short"; readonly missing: number }
  /** `otherOpen`: one bought before is to be played first. */
  | { readonly kind: "wait"; readonly otherOpen: boolean };

export interface TicketCard {
  readonly action: TicketAction;
  /** This is the ticket no game can be started on any more. */
  readonly usedUp: boolean;
}

export type ShownTicketList = Extract<TicketList, { kind: "guest" | "ready" }>;

/** `pending`: a result is still on its way, and until it is there nobody can say how the open ticket ended. */
export function ticketCard(tier: BossTicketTier, list: ShownTicketList, { balance, pending }: { readonly balance: number | null; readonly pending: boolean }): TicketCard {
  if (list.kind === "guest") return { action: { kind: "signIn" }, usedUp: false };
  if (pending) return { action: { kind: "wait", otherOpen: false }, usedUp: false };
  const { open } = list;
  if (open !== null && open.starts < BOSS_TICKET_STARTS) {
    return { action: open.tier === tier ? { kind: "play", lastStart: open.starts === BOSS_TICKET_STARTS - 1 } : { kind: "wait", otherOpen: true }, usedUp: false };
  }
  return { action: saleOf(BOSS_TICKETS[tier].price, balance, open !== null), usedUp: open?.tier === tier };
}

function saleOf(price: number, balance: number | null, closesOld: boolean): TicketAction {
  if (balance === null) return { kind: "wait", otherOpen: false };
  return balance < price ? { kind: "short", missing: price - balance } : { kind: "buy", closesOld };
}

/** The first title the points do not bring yet; undefined once they have brought them all. */
export function nextBossTitle(points: number): (typeof BOSS_TITLES)[number] | undefined {
  return BOSS_TITLES.find((title) => title.points > points);
}

/** The titles that came with the last `awarded` of the points. */
export function newBossTitles(points: number, awarded: number): readonly string[] {
  return BOSS_TITLES.filter((title) => title.points <= points && title.points > points - awarded).map(({ name }) => name);
}
