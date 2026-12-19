import { randomBytes } from "node:crypto";

import { cup, type CupErrorCode } from "@domino-poker/shared";

import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { WalletService } from "../wallet/WalletService.js";
import { entryRef } from "./cupLedger.js";
import type { CupStore, EntryKey } from "./CupStore.js";
import { failureKind } from "./failureKind.js";

/**
 * Registration for the Weekly Cup: who is in, and whose fee the cup holds.
 *
 * Every method has one shape: read the rows, ask a pure function from
 * `@domino-poker/shared` what to write, write it with a guard that fails if the
 * rows changed meanwhile, and read again if it did. No rule is decided here.
 *
 * Money. The ledger cannot join a transaction of ours, so a fee and its entry
 * are separate writes. Two rules keep them together across a crash or a race:
 *
 * 1. The fee of an attempt is taken only after the entry row says `pending` at
 *    that attempt, and the row becomes an entry only from that `pending`.
 * 2. The fee of an attempt goes back only after the row says `withdrawn` at it.
 *
 * So the worst a crash leaves is a fee held without a place, or a place given up
 * without the fee back, and both are finished by `settle`, which reads what the
 * ledger says and completes what the account asked for. There is never a place
 * without a fee, and never a fee returned for a place that is still held.
 */

/** The part of the wallet the cup uses. The wallet's own rules stay in the wallet. */
export type CupMoney = Pick<WalletService, "getBalance" | "debitCupEntry" | "refundCupEntry">;

export interface CupServiceOptions {
  readonly store: CupStore;
  readonly money: CupMoney;
  readonly clock: Clock;
  /** 32 bytes for a cup's `MasterSeed`; `crypto.randomBytes` unless a test gives its own. */
  readonly randomSeed?: () => Uint8Array;
}

export type CupCommandResult =
  | { readonly ok: true; readonly view: cup.CupView }
  | { readonly ok: false; readonly code: CupErrorCode };

/** What one account's command is decided from. */
interface Facts {
  readonly cup: cup.Cup;
  readonly entry: cup.Entry | undefined;
  readonly payment: cup.EntryPayment | undefined;
  readonly balance: number;
  readonly now: number;
}

type Step =
  | { readonly kind: "done" }
  /** Another call changed the rows first: read again and decide again. */
  | { readonly kind: "again" }
  | { readonly kind: "refused"; readonly code: CupErrorCode };

const DONE: Step = { kind: "done" };
const AGAIN: Step = { kind: "again" };

/** How often a command reads again after another call got there first. */
const MAX_TRIES = 5;
/** A repair is at most two writes (mark withdrawn, return the fee) and a look that finds nothing. */
const MAX_REPAIR_STEPS = 3;

export class CupService {
  private readonly store: CupStore;
  private readonly money: CupMoney;
  private readonly clock: Clock;
  private readonly randomSeed: () => Uint8Array;

  constructor(options: CupServiceOptions) {
    this.store = options.store;
    this.money = options.money;
    this.clock = options.clock;
    this.randomSeed = options.randomSeed ?? (() => randomBytes(32));
  }

  /**
   * One turn of the wake loop: apply the transitions the clock has made due, then
   * finish the commands a crash left half done. Safe to run at any time, twice,
   * and from two servers at once.
   */
  async wake(): Promise<void> {
    await this.transitions(this.clock());
    await this.reconcile();
  }

  /** The current cup as everyone sees it; with `userId`, also that account's entry and actions. */
  async current(userId?: string): Promise<cup.CupView> {
    const now = this.clock();
    // Read before the current cup: a cup that is settled between the two reads is then told as neither, never as both.
    const last = await this.store.lastSettled();
    const current = await this.cupAt(now);
    const field = await this.store.field(current.id);
    if (userId === undefined) {
      return cup.cupView({ cup: current, field, now, last });
    }
    const facts = await this.facts(current, userId, now);
    const mine = last === undefined ? undefined : await this.store.account({ cupId: last.id, userId });
    return cup.cupView({ cup: current, field, now, last, account: { ...facts, last: mine } });
  }

  register(userId: string, cupId: string): Promise<CupCommandResult> {
    return this.command(userId, cupId, (facts) => this.pay(userId, facts));
  }

  withdraw(userId: string, cupId: string): Promise<CupCommandResult> {
    return this.command(userId, cupId, (facts) => this.move(userId, facts, cup.decideWithdraw(facts)));
  }

  checkIn(userId: string, cupId: string): Promise<CupCommandResult> {
    return this.command(userId, cupId, (facts) => this.move(userId, facts, cup.decideCheckIn(facts)));
  }

  private async command(
    userId: string,
    cupId: string,
    step: (facts: Facts) => Promise<Step>
  ): Promise<CupCommandResult> {
    for (let tries = 0; tries < MAX_TRIES; tries += 1) {
      const now = this.clock();
      const current = await this.cupAt(now);
      if (current.id !== cupId) {
        return { ok: false, code: "CUP_NOT_CURRENT" };
      }
      await this.settle({ cupId, userId });
      const facts = await this.facts(current, userId, now);
      // A fee that landed while we were reading: finish that command first, then decide.
      const result = cup.entryRepair(facts).kind === "none" ? await step(facts) : AGAIN;
      if (result.kind === "refused") {
        return { ok: false, code: result.code };
      }
      if (result.kind === "done") {
        return { ok: true, view: await this.current(userId) };
      }
    }
    throw new Error("A cup command kept losing to other calls for the same account.");
  }

  /** Register: open the attempt, take its fee, and let `settle` turn the paid attempt into an entry. */
  private async pay(userId: string, facts: Facts): Promise<Step> {
    const decision = cup.decideRegister(facts);
    if (decision.kind !== "pay") {
      return settled(decision);
    }
    const key = { cupId: facts.cup.id, userId };
    const opened = await this.store.openAttempt({ ...key, attempt: decision.attempt, cupStates: decision.cupStates });
    if (opened !== "done") {
      return AGAIN;
    }
    const paid = await this.money.debitCupEntry(userId, entryRef(key.cupId, decision.attempt), decision.fee);
    if (!paid.ok) {
      return { kind: "refused", code: "CUP_INSUFFICIENT_COINS" };
    }
    await this.settle(key);
    return DONE;
  }

  /** Withdraw and check in: one guarded change of the entry, then whatever money follows from it. */
  private async move(userId: string, facts: Facts, decision: cup.WithdrawDecision | cup.CheckInDecision): Promise<Step> {
    if (decision.kind !== "move") {
      return settled(decision);
    }
    const key = { cupId: facts.cup.id, userId };
    const moved = await this.store.moveEntry({ ...key, ...decision });
    if (moved !== "done") {
      return AGAIN;
    }
    await this.settle(key);
    return DONE;
  }

  /**
   * Finishes what a command of this account left half done, from what the ledger
   * says. Idempotent, and safe against the command it may be racing with: both
   * write the same thing, through the same guards.
   */
  private async settle(key: EntryKey): Promise<void> {
    for (let step = 0; step < MAX_REPAIR_STEPS; step += 1) {
      const row = await this.store.getCup(key.cupId);
      if (row === undefined) {
        return;
      }
      const repair = cup.entryRepair({ cup: row, ...(await this.store.account(key)) });
      if (repair.kind === "none") {
        return;
      }
      if (repair.kind === "refund") {
        await this.money.refundCupEntry(key.userId, entryRef(key.cupId, repair.attempt), repair.amount);
      } else {
        await this.store.moveEntry({ ...key, ...repair });
      }
    }
  }

  /**
   * `settle` for every entry of one cup the database shows as half done, now:
   * an admin's retry of a settlement that waits for them. The same repair the
   * wake loop makes. Answers with the kind of each failure; the wake loop tries
   * those again.
   */
  async repair(cupId: string): Promise<string[]> {
    const failures: string[] = [];
    for (const key of await this.store.unsettled()) {
      if (key.cupId === cupId) {
        await this.settle(key).catch((error: unknown) => failures.push(failureKind(error)));
      }
    }
    return failures;
  }

  /** `settle` for every entry the database shows as half done. One that fails does not hold up the rest. */
  private async reconcile(): Promise<void> {
    const failures: unknown[] = [];
    for (const key of await this.store.unsettled()) {
      await this.settle(key).catch((error: unknown) => failures.push(error));
    }
    if (failures.length > 0) {
      throw failures[0];
    }
  }

  /** T1 for the cup of the next start, T2 for every cup whose check-in should be open. */
  private async transitions(now: number): Promise<void> {
    await this.apply(cup.dueCreation(now, await this.store.cupsFrom(cup.newCup(now).id)));
    for (const open of await this.store.cupsInRegistration()) {
      await this.apply(cup.dueTransition(open, now));
    }
  }

  private async apply(transition: cup.Transition): Promise<void> {
    if (transition.kind === "create") {
      await this.store.createCup(transition.cup);
    }
    if (transition.kind === "open_check_in") {
      const seed = this.randomSeed();
      await this.store.openCheckIn({
        cupId: transition.cupId,
        rev: transition.rev,
        seed: Buffer.from(seed).toString("hex"),
        seedCommitment: cup.seedCommitment(seed)
      });
    }
  }

  /** The current cup, after the transitions that are due for it. A timer is a hint; this is the rule. */
  private async cupAt(now: number): Promise<cup.Cup> {
    const current = await this.store.currentCup();
    if (current !== undefined && cup.dueTransition(current, now).kind === "none") {
      return current;
    }
    // The conductor may settle the cup between any two reads here: then no cup is current until the next turn has created the one after it.
    for (let tries = 0; tries < MAX_TRIES; tries += 1) {
      await this.transitions(now);
      const caughtUp = await this.store.currentCup();
      if (caughtUp !== undefined) {
        return caughtUp;
      }
    }
    throw new Error("There is no current cup right after one was created.");
  }

  /**
   * The balance is read before the entry, in that order: if the balance already
   * lacks a fee this cup took, the entry read after it shows that fee as taken.
   */
  private async facts(current: cup.Cup, userId: string, now: number): Promise<Facts> {
    const balance = await this.money.getBalance(userId);
    const account = await this.store.account({ cupId: current.id, userId });
    return { cup: current, ...account, balance, now };
  }
}

/** A decision that writes nothing: refused with its code, or already so. */
function settled(decision: { readonly kind: "refuse"; readonly reason: CupErrorCode } | { readonly kind: "noop" }): Step {
  return decision.kind === "refuse" ? { kind: "refused", code: decision.reason } : DONE;
}
