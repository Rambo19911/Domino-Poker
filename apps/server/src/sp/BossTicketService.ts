import {
  BOSS_TICKETS,
  type BossGamePlacement,
  type BossTicketBoughtAnswer,
  type BossTicketFinishedAnswer,
  type BossTicketRefusal,
  type BossTicketsAnswer,
  type BossTicketStartedAnswer,
  type BossTicketTier,
  type BossTicketView
} from "@domino-poker/shared";

import type { BossTicketStore } from "../storage/BossTicketStore.js";
import type { WalletService } from "../wallet/WalletService.js";
import { finishBossTicket, startBossTicket, type BossTicket } from "./bossTicket.js";

/** The answer of the route, or why there is none. */
export type BossTicketResult<Answer, Refusal extends BossTicketRefusal> =
  | { readonly ok: true; readonly answer: Answer }
  | { readonly ok: false; readonly refusal: Refusal };

export interface BossTicketServiceOptions {
  readonly store: Pick<BossTicketStore, "openBossTicket" | "changeBossTicket">;
  readonly wallet: Pick<WalletService, "buyBossTicket" | "bossPoints">;
  readonly clock: () => number;
}

const refuse = <Refusal extends BossTicketRefusal>(refusal: Refusal) => ({ ok: false, refusal }) as const;

function viewOf({ id, tier, status, starts }: BossTicket): BossTicketView {
  return { id, tier, status, starts };
}

/**
 * Boss tickets: coins go in, points come out. A ticket's game is no ordinary game: nothing here
 * pays a coin, and nothing here knows of the games that rewards, tasks and statistics are counted from.
 */
export class BossTicketService {
  constructor(private readonly options: BossTicketServiceOptions) {}

  async view(userId: string): Promise<BossTicketsAnswer> {
    const { store, wallet } = this.options;
    const [open, points] = await Promise.all([store.openBossTicket(userId), wallet.bossPoints(userId)]);
    return { open: open === undefined ? null : { id: open.id, tier: open.tier, starts: open.starts }, points };
  }

  async buy(
    userId: string,
    wanted: { readonly uuid: string; readonly tier: BossTicketTier }
  ): Promise<BossTicketResult<BossTicketBoughtAnswer, "insufficient_coins" | "ticket_open" | "ticket_mismatch">> {
    const bought = await this.options.wallet.buyBossTicket(userId, wanted);
    switch (bought.status) {
      case "paid":
      case "already":
        return { ok: true, answer: { ticket: viewOf(bought.ticket), balance: bought.balance } };
      case "mismatch":
        return refuse("ticket_mismatch");
      default:
        return refuse(bought.status);
    }
  }

  async start(userId: string, ticketId: string): Promise<BossTicketResult<BossTicketStartedAnswer, "unknown_ticket" | "ticket_used_up">> {
    const { store, clock } = this.options;
    const started = await store.changeBossTicket(userId, ticketId, (before) => {
      const { ticket, answer } = startBossTicket(before, clock());
      return { ticket, answer: { ticket, answer } };
    });
    if (started === undefined) return refuse("unknown_ticket");
    return started.answer === "started" ? { ok: true, answer: { ticket: viewOf(started.ticket) } } : refuse("ticket_used_up");
  }

  /** Sent again, with this place or another, it gets the first answer. */
  async finish(
    userId: string,
    ticketId: string,
    placement: BossGamePlacement
  ): Promise<BossTicketResult<BossTicketFinishedAnswer, "unknown_ticket" | "ticket_not_started" | "finished_too_soon">> {
    const { store, wallet, clock } = this.options;
    const finished = await store.changeBossTicket(userId, ticketId, (before) => {
      const { ticket, answer } = finishBossTicket(before, placement, clock());
      return { ticket, answer: { ticket, answer } };
    });
    if (finished === undefined) return refuse("unknown_ticket");
    if (finished.answer === "not_started") return refuse("ticket_not_started");
    if (finished.answer === "too_soon") return refuse("finished_too_soon");
    const status = finished.ticket.status === "won" ? "won" : "lost";
    return {
      ok: true,
      answer: { status, pointsAwarded: status === "won" ? BOSS_TICKETS[finished.ticket.tier].points : 0, points: await wallet.bossPoints(userId) }
    };
  }
}
