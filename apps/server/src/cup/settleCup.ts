import { cup } from "@domino-poker/shared";

import type { WalletService } from "../wallet/WalletService.js";
import { entryRef, prizeRef } from "./cupLedger.js";
import { CupInvariantError, type CupPlayStore } from "./CupPlayStore.js";
import { failureKind } from "./failureKind.js";

/**
 * Settles a cup: pays the finalists of a finished one (T7), returns every fee
 * of a cancelled one (T8).
 *
 * It decides nothing: `cup.decideSettlement` says what is next, from the
 * entries and the ledger as the store reads them at one instant. The ledger
 * commits by itself, so the order is: write the ledger rows the decision asks
 * for, each applied once by its key; ask again; and only an answer made from
 * rows read after the last write moves the cup on, in the store's guarded
 * transaction. Run twice, by two processes, or again after a crash between any
 * two writes, it ends in the same rows.
 */

export interface SettlementDeps {
  readonly store: Pick<CupPlayStore, "settle">;
  readonly money: Pick<WalletService, "creditCupPrize" | "refundCupEntry">;
  /** One line for the ledger writes of a turn that failed: the cup, how many, and the kinds of failure. Never an account or an amount. */
  readonly log: (line: string) => void;
}

/** The decision a turn ended on. `gaveBack`: the cup that is refunded had donations, and they are back too. */
export type Settled = cup.Settlement & { readonly gaveBack?: true };

/**
 * One turn. Answers with the decision it ended on: `paid` or `refunded` when
 * this turn closed the cup; `pay`, `refund` or `wait` when the next turn has to
 * go on; `undefined` when the cup had moved on already. Numbers that do not fit
 * throw `CupInvariantError`.
 */
export async function settleCup(deps: SettlementDeps, due: { readonly cupId: string; readonly rev: number }): Promise<Settled | undefined> {
  const { cupId } = due;
  const owed = await decided(deps, due);
  if (owed?.kind !== "pay" && owed?.kind !== "refund") {
    return owed;
  }
  const writes =
    owed.kind === "pay"
      ? owed.prizes.map((prize) => () => deps.money.creditCupPrize(prize.userId, prizeRef(cupId), prize.amount))
      : owed.fees.map((fee) => () => deps.money.refundCupEntry(fee.userId, entryRef(cupId, fee.attempt), fee.amount));
  // One that fails does not hold up the others: each is a row of its own.
  const failures: string[] = [];
  for (const write of writes) {
    try {
      await write();
    } catch (error) {
      failures.push(failureKind(error));
    }
  }
  if (failures.length > 0) {
    const what = owed.kind === "pay" ? "prizes not paid" : "fees not returned";
    deps.log(`[cup] ${cupId}: ${failures.length} of ${writes.length} ${what} (${[...new Set(failures)].join(", ")}); the next turn tries again`);
    return owed;
  }
  // Every row is written. The cup moves on if the ledger, read again, says so.
  return decided(deps, due);
}

async function decided(deps: SettlementDeps, due: { readonly cupId: string; readonly rev: number }): Promise<Settled | undefined> {
  const read: { facts?: cup.SettlementFacts } = {};
  const decision = await deps.store.settle({ ...due, decide: (facts) => cup.decideSettlement((read.facts = facts)) });
  if (decision?.kind === "stop") {
    throw new CupInvariantError(due.cupId, decision.problem);
  }
  return decision?.kind === "refunded" && read.facts?.donations !== undefined ? { ...decision, gaveBack: true } : decision;
}
