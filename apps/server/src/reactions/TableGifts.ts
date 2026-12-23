import { GIFT_PRICES, type GiftErrorCode, type GiftRequest, type SeatGift, type TableGift } from "@domino-poker/shared";

import type { GiftTill } from "./GiftTill.js";
import type { TableSender } from "./TableReactions.js";

/**
 * The gifts of one match, the same for every game: who may give, what each seat
 * was given in the round, and that one payment is one gift. It knows no message
 * and no room, and no wallet but the sender's. The game holds one for each
 * match, tells everyone what was given, and says when a round is over. Nothing
 * of it is stored but the payment: after a crash the seats show none.
 */

export interface GiftSender extends TableSender {
  /** Whether the match is still on, with or without the sender. Asked again after the payment, so it must look, not remember. */
  readonly matchOn: () => boolean;
}

export type GiftVerdict =
  | {
      readonly ok: true;
      readonly gift: TableGift;
      /** The sender's coins after it: for nobody else. */
      readonly balance: number;
      /** `sender`: the gift is paid, but the table was told of it before, or its match is over. */
      readonly audience: "table" | "sender";
    }
  /** The last three: each game has its own words for them. */
  | { readonly ok: false; readonly error: GiftErrorCode | "not_playing" | "account_needed" | "own_seat" };

const refused = (error: Extract<GiftVerdict, { readonly ok: false }>["error"]): GiftVerdict => ({ ok: false, error });

export class TableGifts {
  private readonly shown = new Map<number, SeatGift>();
  /** The payments the table was told of, each by its account and uuid. */
  private readonly told = new Set<string>();
  private lastRoundOver = Number.NEGATIVE_INFINITY;

  /**
   * `match`: the match's own name, never another's and the same after a crash: it is part of what
   * is paid for. `openedAt`: from when on this object has seen every gift of the match.
   */
  constructor(
    private readonly till: GiftTill,
    private readonly match: string,
    private readonly openedAt: number
  ) {}

  /** The gifts the seat was given in the round being played. */
  at(seat: number): SeatGift | undefined {
    return this.shown.get(seat);
  }

  /** The round is over and its gifts are gone; true if there were any. One paid for since shows in the next round, so a round told of twice ends once. */
  roundOver(round: number): boolean {
    if (round <= this.lastRoundOver) {
      return false;
    }
    this.lastRoundOver = round;
    const any = this.shown.size > 0;
    this.shown.clear();
    return any;
  }

  /**
   * All that can be refused is, before anything is paid. A match has a person or a bot in each of
   * its four seats, so any seat but the sender's own can be given to. Rejects if the wallet could
   * not say whether the gift was paid: the same request may then be sent again.
   */
  send(sender: GiftSender, request: GiftRequest, now: number): GiftVerdict | Promise<GiftVerdict> {
    const fromSeat = sender.seatNow();
    if (fromSeat === undefined) return refused("not_playing");
    if (sender.userId === undefined) return refused("account_needed");
    if (fromSeat === request.toSeat) return refused("own_seat");
    return this.pay(sender.userId, sender, { fromSeat: fromSeat as TableGift["fromSeat"], toSeat: request.toSeat, giftId: request.giftId }, request.uuid, now);
  }

  private async pay(userId: string, sender: GiftSender, gift: TableGift, uuid: string, now: number): Promise<GiftVerdict> {
    const { toSeat, giftId } = gift;
    const payment = await this.till.pay(userId, { uuid, kind: "gift", item: giftId, price: GIFT_PRICES[giftId], target: `${this.match}:${toSeat}` }, now);
    switch (payment.status) {
      case "rate_limited":
        return refused("gift_rate_limited");
      case "mismatch":
        return refused("gift_mismatch");
      case "insufficient_coins":
        return refused("insufficient_coins");
      case "paid":
      case "already": {
        const isNew = sender.matchOn() && this.takeTelling(`${userId}:${uuid}`, payment);
        if (isNew) {
          this.shown.set(toSeat, { giftId, count: (this.shown.get(toSeat)?.count ?? 0) + 1 });
        }
        return { ok: true, gift, balance: payment.balance, audience: isNew ? "table" : "sender" };
      }
    }
  }

  /**
   * Whether the table is told of the payment now: once at most. Not simply `paid`: when the
   * wallet's answer was lost after it took the coins, the same request comes back as `already`,
   * and the gift is still owed. One paid before this object was made may have been told, so it is not.
   */
  private takeTelling(name: string, { status, paidAt }: { readonly status: "paid" | "already"; readonly paidAt: number }): boolean {
    if (this.told.has(name) || (status === "already" && paidAt < this.openedAt)) {
      return false;
    }
    this.told.add(name);
    return true;
  }
}
