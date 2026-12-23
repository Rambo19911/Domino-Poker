import type { Spend, SpendResult } from "../storage/CoinStore.js";
import type { WalletService } from "../wallet/WalletService.js";

/**
 * Where every gift of the server is paid for, whatever the game: an account
 * gives once in ten seconds, at all its tables together. One lives as long as
 * the server.
 */

export const GIFT_INTERVAL_MS = 10_000;

export type Payment = SpendResult | { readonly status: "rate_limited" };

/** An account's turn to give. It is one uuid's: the same request sent again belongs to it, any other waits for the next. */
interface Turn {
  readonly uuid: string;
  /** Requests whose payment is under way. */
  asking: number;
  /** When the gift was paid; `undefined` while it is not. */
  paidAt: number | undefined;
}

export class GiftTill {
  private readonly turns = new Map<string, Turn>();

  constructor(private readonly wallet: Pick<WalletService, "spend">) {}

  /**
   * Pays, if the account has a turn now. Only a gift that was paid takes one: after a refusal, or
   * an error, the account may ask again at once. Rejects if the wallet does; whether the coins
   * were taken is then not known, and the same uuid finds it out without paying twice.
   */
  async pay(userId: string, spend: Spend, now: number): Promise<Payment> {
    const turn = this.turnOf(userId, spend.uuid, now);
    if (turn === undefined) {
      return { status: "rate_limited" };
    }
    turn.asking += 1;
    try {
      const result = await this.wallet.spend(userId, spend);
      if (result.status === "paid" || result.status === "already") {
        turn.paidAt = result.paidAt;
      }
      return result;
    } finally {
      turn.asking -= 1;
    }
  }

  /** The account's turn, if the uuid may have it. Lets go of every turn that is over, and of each that nothing was paid in. */
  private turnOf(userId: string, uuid: string, now: number): Turn | undefined {
    for (const [account, { asking, paidAt }] of this.turns) {
      if (asking === 0 && (paidAt === undefined || now - paidAt >= GIFT_INTERVAL_MS)) {
        this.turns.delete(account);
      }
    }
    const taken = this.turns.get(userId);
    if (taken !== undefined) {
      return taken.uuid === uuid ? taken : undefined;
    }
    const turn: Turn = { uuid, asking: 0, paidAt: undefined };
    this.turns.set(userId, turn);
    return turn;
  }
}

/** For a server without wallets: nobody has coins for a gift. */
export const noGiftTill = (): GiftTill => new GiftTill({ spend: async () => ({ status: "insufficient_coins" }) });
