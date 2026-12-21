import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { WalletService } from "../wallet/WalletService.js";
import type { ClassicStore, EntryFee, MatchBegin, MatchCancel, MatchSettlement } from "./ClassicStore.js";
import { failureKind } from "../cup/failureKind.js";

/**
 * How a room's money effects land in the books (design 07, "Nauda"). The
 * ledger moves coins once per key; the hold rows say where each fee is. Every
 * step writes in the order that a crash between any two writes leaves the
 * books for the reconcile loop to finish, never to pay twice:
 *
 *   debit  — the hold row (pending) first, then the fee, then held or dropped;
 *   refund — the coins first, then the row;
 *   settle — the rows and the planned prizes in one transaction, then the prizes.
 *
 * Nothing here throws. A step that fails is logged; what it left open is the
 * reconcile loop's (`classicReconcile.ts`).
 */
export interface ClassicMoney {
  /** Takes a seat's fee. `true` only if the ledger is known to have taken it. */
  debit(fee: EntryFee): Promise<boolean>;
  refund(refund: { readonly entryId: string; readonly userId: string; readonly fee: number }): Promise<void>;
  /** The match's row, and its fees banked. */
  begin(match: MatchBegin): Promise<void>;
  forfeit(matchId: string, entryId: string): Promise<void>;
  /** The match ended: its fees settled and its prizes paid. */
  settle(settlement: MatchSettlement): Promise<void>;
  /** The match was cancelled: what its leavers forfeited burns. The others' refunds are separate. */
  cancel(cancel: MatchCancel): Promise<void>;
}

export type ClassicWallet = Pick<WalletService, "debitClassicEntry" | "refundClassicEntry" | "payClassicPrize">;

export interface LedgerMoneyDeps {
  readonly store: ClassicStore;
  readonly wallet: ClassicWallet;
  readonly clock: Clock;
  readonly log: (line: string) => void;
}

export class LedgerMoney implements ClassicMoney {
  constructor(private readonly deps: LedgerMoneyDeps) {}

  async debit(fee: EntryFee): Promise<boolean> {
    const { store, wallet, clock } = this.deps;
    if (!(await this.attempt(`hold ${fee.entryId}`, () => store.holdPending(fee, clock())))) {
      return false;
    }
    let taken: boolean;
    try {
      taken = (await wallet.debitClassicEntry(fee.userId, fee.entryId, fee.fee)).ok;
    } catch (error) {
      // Whether the coins moved is unknown: the row stays pending, and the loop asks the ledger once the room is gone.
      this.deps.log(`[classic] debit ${fee.entryId} failed (${failureKind(error)})`);
      return false;
    }
    await this.attempt(`hold ${fee.entryId}`, () => (taken ? store.holdTaken(fee.entryId, clock()) : store.holdDropped(fee.entryId)));
    return taken;
  }

  async refund(refund: { readonly entryId: string; readonly userId: string; readonly fee: number }): Promise<void> {
    const { store, wallet, clock } = this.deps;
    if (await this.attempt(`refund ${refund.entryId}`, () => wallet.refundClassicEntry(refund.userId, refund.entryId, refund.fee))) {
      await this.attempt(`refund ${refund.entryId}`, () => store.holdRefunded(refund.entryId, clock()));
    }
  }

  async begin(match: MatchBegin): Promise<void> {
    await this.attempt(`begin ${match.matchId}`, () => this.deps.store.beginMatch(match, this.deps.clock()));
  }

  async forfeit(matchId: string, entryId: string): Promise<void> {
    await this.attempt(`forfeit ${entryId}`, () => this.deps.store.holdForfeited(matchId, entryId, this.deps.clock()));
  }

  async settle(settlement: MatchSettlement): Promise<void> {
    const { store, wallet } = this.deps;
    // No prize moves unless the fees it is paid from are written as paid: else a restart would return them too.
    if (!(await this.attempt(`settle ${settlement.matchId}`, () => store.settleMatch(settlement, this.deps.clock())))) {
      return;
    }
    let all = true;
    for (const payout of settlement.payouts) {
      all = (await this.attempt(`payout ${payout.ref}`, () => wallet.payClassicPrize(payout.userId, payout.ref, payout.amount))) && all;
    }
    if (all) {
      await this.attempt(`payout ${settlement.matchId}`, () => store.payoutsDone(settlement.matchId));
    }
  }

  async cancel(cancel: MatchCancel): Promise<void> {
    await this.attempt(`cancel ${cancel.matchId}`, () => this.deps.store.cancelMatch(cancel, this.deps.clock()));
  }

  private async attempt(what: string, write: () => Promise<unknown>): Promise<boolean> {
    try {
      await write();
      return true;
    } catch (error) {
      this.deps.log(`[classic] ${what} failed (${failureKind(error)})`);
      return false;
    }
  }
}
