import { failureKind } from "../cup/failureKind.js";
import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { ClassicWallet } from "./classicMoney.js";
import type { ClassicStore, OpenHold } from "./ClassicStore.js";

/**
 * The reconcile loop (design 07, "Turēšana", "Avārija katrā stāvoklī"): what
 * the books hold open for a room that is no longer live is settled here. Run
 * at start, when no room is live, and every minute after.
 *
 *   - a held or banked fee comes back (`classic_refund`, ref = its entryId);
 *   - a pending fee comes back if the ledger took it, else its row goes;
 *   - a match with no end ended abnormally; what its leavers forfeited burns;
 *   - a match whose prizes were decided pays the ones not yet in the ledger.
 *
 * Only a room that `ClassicRooms` no longer has is touched; a room is dropped
 * only after every money step of its last change is done. A forfeited fee is
 * never returned. Each step is keyed, so a pass that runs beside a room's own
 * write, or twice, pays nothing twice; a step that fails is left for the next.
 */

export interface ReconcileDeps {
  readonly store: ClassicStore;
  readonly wallet: Pick<ClassicWallet, "refundClassicEntry" | "payClassicPrize">;
  readonly clock: Clock;
  readonly isLive: (roomId: string) => boolean;
  readonly log: (line: string) => void;
}

export interface ReconcileReport {
  readonly refunded: number;
  readonly dropped: number;
  readonly abandoned: number;
  /** Matches whose prizes are now all paid. */
  readonly paid: number;
}

export async function reconcileClassic(deps: ReconcileDeps): Promise<ReconcileReport> {
  const outcomes = await settleHolds(deps);
  return {
    refunded: outcomes.filter((outcome) => outcome === "refunded").length,
    dropped: outcomes.filter((outcome) => outcome === "dropped").length,
    abandoned: await abandonMatches(deps),
    paid: await payMatches(deps)
  };
}

/** The fees still open in rooms this process does not hold. */
async function settleHolds(deps: ReconcileDeps): Promise<("refunded" | "dropped" | "failed")[]> {
  const outcomes: ("refunded" | "dropped" | "failed")[] = [];
  for (const hold of await deps.store.openHolds()) {
    if (!deps.isLive(hold.roomId)) {
      outcomes.push(await settleHold(deps, hold));
    }
  }
  return outcomes;
}

/** Matches that never ended, in rooms this process does not hold. */
async function abandonMatches(deps: ReconcileDeps): Promise<number> {
  let abandoned = 0;
  for (const match of await deps.store.unendedMatches()) {
    if (!deps.isLive(match.roomId) && (await attempt(deps, `abandon ${match.matchId}`, () => deps.store.abandonMatch(match.matchId, deps.clock())))) {
      abandoned += 1;
    }
  }
  return abandoned;
}

/** Matches whose prizes were decided but not all paid. */
async function payMatches(deps: ReconcileDeps): Promise<number> {
  let paid = 0;
  for (const match of await deps.store.unpaidMatches()) {
    if (await payAll(deps, match.matchId, match.payouts)) {
      paid += 1;
    }
  }
  return paid;
}

async function settleHold(deps: ReconcileDeps, hold: OpenHold): Promise<"refunded" | "dropped" | "failed"> {
  const what = `refund ${hold.entryId}`;
  return attemptTo(deps, what, async () => {
    if (hold.state === "pending" && !(await deps.store.debitTaken(hold.userId, hold.entryId))) {
      await deps.store.holdDropped(hold.entryId);
      return "dropped";
    }
    await deps.wallet.refundClassicEntry(hold.userId, hold.entryId, hold.fee);
    await deps.store.holdRefunded(hold.entryId, deps.clock());
    deps.log(`[classic] reconcile refunded ${hold.entryId}`);
    return "refunded";
  });
}

async function payAll(deps: ReconcileDeps, matchId: string, payouts: readonly { readonly ref: string; readonly userId: string; readonly amount: number }[]): Promise<boolean> {
  const done = await attemptTo(deps, `payout ${matchId}`, async () => {
    for (const payout of payouts) {
      await deps.wallet.payClassicPrize(payout.userId, payout.ref, payout.amount);
    }
    await deps.store.payoutsDone(matchId);
    deps.log(`[classic] reconcile paid ${matchId}`);
    return "paid";
  });
  return done === "paid";
}

async function attempt(deps: ReconcileDeps, what: string, work: () => Promise<void>): Promise<boolean> {
  return (await attemptTo(deps, what, async () => (await work(), "done"))) === "done";
}

async function attemptTo<T extends string>(deps: ReconcileDeps, what: string, work: () => Promise<T>): Promise<T | "failed"> {
  try {
    return await work();
  } catch (error) {
    deps.log(`[classic] reconcile ${what} failed (${failureKind(error)})`);
    return "failed";
  }
}
