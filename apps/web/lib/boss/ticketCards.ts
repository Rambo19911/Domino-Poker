import { BOSS_TICKET_STARTS, BOSS_TICKETS, BOSS_TITLES, type BossTicketTier } from "@domino-poker/shared";

import type { TicketList } from "./ticketStore";

/** What the player can do with each ticket now, and how far their boss points have brought them. */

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

export type ShownTicketList = Extract<TicketList, { kind: "guest" | "ready" }>;

/** `pending`: a result is still on its way, and until it is there nobody can say how the open ticket ended. */
export function ticketAction(tier: BossTicketTier, list: ShownTicketList, { balance, pending }: { readonly balance: number | null; readonly pending: boolean }): TicketAction {
  if (list.kind === "guest") return { kind: "signIn" };
  if (pending) return { kind: "wait", otherOpen: false };
  const { open } = list;
  if (open !== null && open.starts < BOSS_TICKET_STARTS) {
    return open.tier === tier ? { kind: "play", lastStart: open.starts === BOSS_TICKET_STARTS - 1 } : { kind: "wait", otherOpen: true };
  }
  return saleOf(BOSS_TICKETS[tier].price, balance, open !== null);
}

function saleOf(price: number, balance: number | null, closesOld: boolean): TicketAction {
  if (balance === null) return { kind: "wait", otherOpen: false };
  return balance < price ? { kind: "short", missing: price - balance } : { kind: "buy", closesOld };
}

/** A title on the ladder of boss points. */
export interface LadderStep {
  readonly name: string;
  /** How many points it takes. */
  readonly points: number;
  readonly state: "reached" | "next" | "later";
  /** How much of the way from the title before is behind the player, 0 to 1. */
  readonly done: number;
}

export function bossLadder(points: number): readonly LadderStep[] {
  const next = nextBossTitle(points)?.title;
  return BOSS_TITLES.map(({ name, points: needed }, index) => {
    const from = BOSS_TITLES[index - 1]?.points ?? 0;
    return {
      name,
      points: needed,
      state: points >= needed ? "reached" : name === next ? "next" : "later",
      done: Math.min(1, Math.max(0, (points - from) / (needed - from)))
    };
  });
}

/** The first title the points do not bring yet, and how many are missing to it; undefined once they have brought them all. */
export function nextBossTitle(points: number): { readonly title: string; readonly missing: number } | undefined {
  const next = BOSS_TITLES.find((title) => title.points > points);
  return next === undefined ? undefined : { title: next.name, missing: next.points - points };
}

/** The titles that came with the last `awarded` of the points. */
export function newBossTitles(points: number, awarded: number): readonly string[] {
  return BOSS_TITLES.filter((title) => title.points <= points && title.points > points - awarded).map(({ name }) => name);
}
