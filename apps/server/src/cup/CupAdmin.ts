import { cup } from "@domino-poker/shared";

import type { Clock } from "../timers/TurnTimerScheduler.js";
import type { CupConductor } from "./CupConductor.js";
import type { AdminCupOverview, AdminCupView } from "./cupAdminView.js";
import type { CupJournal, CupJournalView } from "./cupJournal.js";
import type { CupService } from "./CupService.js";
import type { CupStore } from "./CupStore.js";
import type { CupTables } from "./CupTables.js";

/**
 * The Weekly Cup as the owner sees it on the admin page, and the three things
 * he may do to a cup when something has gone wrong. It decides nothing: what is
 * allowed is `cup.decideResume`, `cup.decideAdminCancel` and
 * `cup.decideSettlementRetry`, asked with the rows as they are now; a write is
 * made only if the rows are still as the decision saw them.
 *
 * No coin moves here. A cup cancelled by hand is refunded by the conductor's
 * own settlement on its next pass; a settlement that waits is tried again by
 * registration's own repair and the conductor's own settlement turn. Every fee,
 * donation, refund and prize goes through the ledger with its one key, so an action run
 * twice, or again after a crash half way, ends in the same rows.
 */

/** How many cups the page shows: the current one and those before it. */
export const ADMIN_CUPS = 5;

/** Logins of a cup's accounts that count for a shared address: from a month before its start to a day after it. */
export const SHARED_IP_WINDOW = { before: 30 * 24 * 60 * 60 * 1000, after: 24 * 60 * 60 * 1000 } as const;

/** How often an action reads again when the cup moved on between its read and its write. */
const MAX_TRIES = 5;

export interface AdminLease {
  readonly owner: string;
  readonly expiresAt: number;
  readonly aliveAt: number;
}

export interface AdminEntry {
  readonly userId: string;
  readonly name: string;
  readonly state: cup.EntryState;
  readonly attempt: number;
  readonly outStage: number | null;
  readonly finalPlace: number | null;
  readonly prize: number | null;
}

export interface AdminDonation extends cup.SettlementDonation {
  readonly name: string;
  readonly at: number;
  /** The account is deleted. */
  readonly gone: boolean;
}

/** One cup's rows, read at one instant. `seed` only of a cup that is over. */
export interface AdminCupFacts {
  readonly cup: cup.Cup;
  readonly halted: string | null;
  readonly fieldSize: number | null;
  readonly seed: string | null;
  readonly stages: readonly (cup.StageFact & { readonly tablesDone: number })[];
  readonly entries: readonly AdminEntry[];
  readonly donations: readonly AdminDonation[];
  readonly ledger: readonly cup.CupLedgerRow[];
  readonly tables: readonly { readonly stage: number; readonly tableNo: number; readonly userIds: readonly string[] }[];
  readonly logins: readonly { readonly userId: string; readonly ip: string }[];
}

export interface CupAdminStore {
  /** The ids of the latest cups, by start, the latest first. */
  recentCups(limit: number): Promise<readonly string[]>;
  cupFacts(cupId: string, loginWindowMs: { readonly before: number; readonly after: number }): Promise<AdminCupFacts | undefined>;
  /** The conductor's lease, if any server ever conducted. */
  lease(): Promise<AdminLease | undefined>;
  /** Lifts the stop, if it is still `halted`. */
  resume(cupId: string, halted: string): Promise<boolean>;
  /** Cancels the cup for `admin` and lifts its stop, if its row is still as `seen`. */
  cancel(cupId: string, seen: { readonly rev: number; readonly halted: string | null }): Promise<boolean>;
}

export interface CupAdminDeps {
  readonly store: Pick<CupStore, "field"> & { readonly admin: CupAdminStore };
  readonly service: Pick<CupService, "repair">;
  readonly conductor: Pick<CupConductor, "owner" | "settleNow">;
  readonly tables: Pick<CupTables, "publicViews" | "waitingFor">;
  readonly journal: CupJournal;
  /** One line for each action done, to the log and the journal, as the conductor's lines go. */
  readonly log: (line: string) => void;
  readonly clock: Clock;
  /** Asks the conductor for a pass soon: a cancelled cup is refunded in it. */
  readonly wakeNow: () => void;
}

/** Donations an action on a cup sends back. */
export interface DonationsBack {
  readonly count: number;
  readonly amount: number;
}

/** They as the end of a sentence about the fees; nothing when there are none. */
export const andDonations = (back: DonationsBack | undefined): string => (back === undefined ? "" : ` and ${back.count} donations of ${back.amount}`);

export type AdminRefused = { readonly ok: false; readonly error: "cup_not_found" | cup.AdminRefusal };

export type ResumeResult = { readonly ok: true; readonly problem: string } | AdminRefused;
export type CancelResult = { readonly ok: true; readonly from: cup.CupState; readonly fees: number; readonly amount: number } | AdminRefused;
export type RetryResult =
  | {
      readonly ok: true;
      /** The fees it waited for. */
      readonly waited: readonly cup.HeldFee[];
      /** Registrations whose repair failed, by kind of failure: they are tried again by the wake loop. */
      readonly repairFailures: readonly string[];
      /** Where the settlement turn ended: `paid`, or what it still waits for. `none` if another turn had moved the cup on. */
      readonly settlement: cup.Settlement["kind"] | "none";
    }
  | AdminRefused;

export class CupAdmin {
  constructor(private readonly deps: CupAdminDeps) {}

  async overview(): Promise<AdminCupOverview> {
    const { store, journal, clock, conductor } = this.deps;
    const now = clock();
    const lease = await store.admin.lease();
    const cups: AdminCupView[] = [];
    for (const cupId of await store.admin.recentCups(ADMIN_CUPS)) {
      const facts = await store.admin.cupFacts(cupId, SHARED_IP_WINDOW);
      if (facts !== undefined) {
        cups.push(await this.cupView(facts, lease, now));
      }
    }
    return {
      now,
      conductor: {
        owner: lease?.owner ?? null,
        here: lease?.owner === conductor.owner,
        aliveAt: lease?.aliveAt ?? null,
        expiresAt: lease?.expiresAt ?? null,
        outage: cup.outage(lease?.aliveAt, now)
      },
      journal: copyJournal(journal.view()),
      cups
    };
  }

  async resume(cupId: string): Promise<ResumeResult> {
    const { store, clock } = this.deps;
    for (let tries = 0; tries < MAX_TRIES; tries += 1) {
      const facts = await store.admin.cupFacts(cupId, SHARED_IP_WINDOW);
      if (facts === undefined) {
        return { ok: false, error: "cup_not_found" };
      }
      const lease = await store.admin.lease();
      const decision = cup.decideResume({ halted: facts.halted, aliveAt: lease?.aliveAt, now: clock() });
      if (!decision.allowed) {
        return { ok: false, error: decision.reason };
      }
      if (await store.admin.resume(cupId, facts.halted!)) {
        this.deps.log(`[cup] ${cupId}: the stop was lifted by the admin`);
        // The conductor looks at the numbers again on its next pass.
        this.deps.wakeNow();
        return { ok: true, problem: facts.halted! };
      }
    }
    throw new Error("A cup kept changing while it was resumed.");
  }

  async cancel(cupId: string): Promise<CancelResult> {
    const { store } = this.deps;
    for (let tries = 0; tries < MAX_TRIES; tries += 1) {
      const facts = await store.admin.cupFacts(cupId, SHARED_IP_WINDOW);
      if (facts === undefined) {
        return { ok: false, error: "cup_not_found" };
      }
      const prizesInLedger = facts.ledger.filter((row) => row.reason === "cup_prize").length;
      const decision = cup.decideAdminCancel({ state: facts.cup.state, halted: facts.halted, prizesInLedger });
      if (!decision.allowed) {
        return { ok: false, error: decision.reason };
      }
      if (await store.admin.cancel(cupId, { rev: facts.cup.rev, halted: facts.halted })) {
        const held = cup.heldFees(facts.ledger);
        const amount = sum(held.map((fee) => fee.amount));
        const donations = donationsBack(cup.heldDonations(facts.ledger));
        this.deps.log(`[cup] ${cupId}: cancelled by the admin, ${held.length} fees of ${amount}${andDonations(donations)} go back`);
        // Its fees and donations go back in the conductor's next pass.
        this.deps.wakeNow();
        return { ok: true, from: facts.cup.state, fees: held.length, amount };
      }
    }
    throw new Error("A cup kept changing while it was cancelled.");
  }

  /**
   * The donations `action` sends back, for its answer and the audit log: a cancellation all that the
   * cup holds, a retry those the settlement waits for. Asked before the action; `undefined` for none.
   */
  async donationsGoingBack(cupId: string, action: "cancel" | "retry-settlement"): Promise<DonationsBack | undefined> {
    const facts = await this.deps.store.admin.cupFacts(cupId, SHARED_IP_WINDOW);
    if (facts === undefined) {
      return undefined;
    }
    if (action === "cancel") {
      return donationsBack(cup.heldDonations(facts.ledger));
    }
    const settlement = settlementOf(facts);
    return settlement?.kind === "wait_donations" ? donationsBack(settlement.donations) : undefined;
  }

  async retrySettlement(cupId: string): Promise<RetryResult> {
    const { store, service, conductor } = this.deps;
    const facts = await store.admin.cupFacts(cupId, SHARED_IP_WINDOW);
    if (facts === undefined) {
      return { ok: false, error: "cup_not_found" };
    }
    const settlement = settlementOf(facts);
    const decision = cup.decideSettlementRetry({ state: facts.cup.state, halted: facts.halted, settlement });
    if (!decision.allowed) {
      return { ok: false, error: decision.reason };
    }
    const repairFailures = await service.repair(cupId);
    const settled = await conductor.settleNow(cupId);
    this.deps.log(`[cup] ${cupId}: the admin tried the settlement again: ${settled?.kind ?? "none"}`);
    return { ok: true, waited: settlement?.kind === "wait" ? settlement.fees : [], repairFailures, settlement: settled?.kind ?? "none" };
  }

  private async cupView(facts: AdminCupFacts, lease: AdminLease | undefined, now: number): Promise<AdminCupView> {
    const { cup: row, halted, ledger } = facts;
    const field = await this.deps.store.field(row.id);
    const held = cup.heldFees(ledger);
    const prizes = ledger.filter((entry) => entry.reason === "cup_prize");
    const flags = cup.sharedIpFlags({ logins: facts.logins, tables: facts.tables });
    const settlement = settlementOf(facts);
    const donations = donationsOf(facts);
    return {
      id: row.id,
      state: row.state,
      localStart: row.localStart,
      timeZone: row.timeZone,
      startsAt: row.startsAt,
      rev: row.rev,
      entryFee: row.entryFee,
      guarantee: row.guarantee,
      entries: field.entries,
      checkedIn: field.checkedIn,
      // Of a cup that was drawn all who did not come, also those whose account is deleted since.
      noShows: facts.fieldSize === null ? 0 : field.entries - field.checkedIn,
      fieldSize: facts.fieldSize,
      prizePool: cup.prizePool(field, row),
      prizes: cup.prizes(field, row),
      halted,
      cancelReason: row.cancelReason,
      seedCommitment: row.seedCommitment,
      seed: facts.seed,
      money: {
        feesHeld: held.length,
        held: sum(held.map((fee) => fee.amount)),
        refunded: sum(ledger.filter((entry) => entry.reason === "cup_refund").map((entry) => entry.delta)),
        prizesPaid: sum(prizes.map((entry) => entry.delta))
      },
      ...(donations !== undefined ? { donations } : {}),
      stages: facts.stages.map((stage) => ({
        index: stage.index,
        rule: stage.rule,
        players: stage.players,
        tables: stage.tables,
        tablesDone: stage.tablesDone,
        rounds: stage.rounds,
        state: stage.state,
        startsAt: stage.startsAt
      })),
      live: this.liveTables(row.id, now),
      settlement: settlement === undefined ? null : toJson(settlement),
      entryList: facts.entries.map((entry) => ({ ...entry, sharedIp: copyFlag(flags.get(entry.userId)) })),
      actions: {
        resume: cup.decideResume({ halted, aliveAt: lease?.aliveAt, now }),
        retrySettlement: cup.decideSettlementRetry({ state: row.state, halted, settlement }),
        cancel: cup.decideAdminCancel({ state: row.state, halted, prizesInLedger: prizes.length })
      }
    };
  }

  /** The cup's tables live on this server: where each is, and whether it is paused or stuck. */
  private liveTables(cupId: string, now: number): AdminCupView["live"] {
    const { tables } = this.deps;
    return tables
      .publicViews(cupId)
      .map(({ view, watchers }) => {
        const table = cup.tableNow(view, watchers);
        const wait = tables.waitingFor({ cupId, stage: view.stage, tableNo: view.tableNo });
        const stalled = wait !== undefined && cup.isStalled(wait, now) ? { on: wait.kind, overdueMs: now - wait.at } : null;
        return { stage: table.stage, tableNo: table.tableNo, moment: table.moment, round: table.round, watchers, paused: table.paused === true, stalled };
      })
      .sort((a, b) => a.stage - b.stage || a.tableNo - b.tableNo);
  }
}

const sum = (numbers: readonly number[]): number => numbers.reduce((total, value) => total + value, 0);

const donationsBack = (held: readonly cup.HeldDonation[]): DonationsBack | undefined =>
  held.length === 0 ? undefined : { count: held.length, amount: sum(held.map((donation) => donation.amount)) };

/**
 * The cup's donations for the page. From their rows, which stay when an account is deleted and its ledger goes;
 * the ledger only tells of one that is `pending` whether its coins were taken: one that took none is no donation.
 */
function donationsOf({ donations, ledger }: AdminCupFacts): AdminCupView["donations"] {
  const taken = donations.filter(
    ({ state, userId, donationId }) => state !== "pending" || ledger.some((row) => row.reason === "cup_donation" && row.userId === userId && row.donationId === donationId)
  );
  if (taken.length === 0) {
    return undefined;
  }
  const amountIn = (state: cup.DonationState): cup.DonationAmount[] => taken.flatMap((donation) => (donation.state === state ? [donation.amount] : []));
  const confirmed = cup.donatedInAll(amountIn("confirmed"));
  const inPool = confirmed === undefined ? 0 : cup.intoFund(confirmed);
  return {
    given: sum(taken.map((donation) => donation.amount)),
    inPool,
    burned: (confirmed ?? 0) - inPool,
    returned: sum(amountIn("refunded")),
    list: taken.map(({ gone, userId, ...donation }) => ({ userId: gone ? null : userId, ...donation }))
  };
}

const copyFlag = (flag: cup.SharedIpFlag | undefined): AdminCupView["entryList"][number]["sharedIp"] =>
  flag === undefined ? null : { ips: [...flag.ips], with: [...flag.with], sameTable: [...flag.sameTable] };

const copyJournal = (view: CupJournalView): AdminCupOverview["journal"] => ({ since: view.since, counts: { ...view.counts }, recent: view.recent.map((event) => ({ ...event })) });

/** What the settlement says of a finished or cancelled cup's rows now; nothing for a cup in any other state. */
function settlementOf(facts: AdminCupFacts): cup.Settlement | undefined {
  const { state, entryFee, guarantee } = facts.cup;
  if (state !== "finished" && state !== "cancelled") {
    return undefined;
  }
  return cup.decideSettlement({
    cup: { state, entryFee, guarantee },
    entries: facts.entries.map((entry) => ({ userId: entry.userId, attempt: entry.attempt, state: entry.state, finalPlace: entry.finalPlace })),
    donations: facts.donations,
    ledger: facts.ledger
  });
}

function toJson(settlement: cup.Settlement): NonNullable<AdminCupView["settlement"]> {
  switch (settlement.kind) {
    case "pay":
      return { kind: "pay", prizes: [...settlement.prizes] };
    case "refund":
      return { kind: "refund", fees: [...settlement.fees] };
    case "paid":
      return { kind: "paid", pool: settlement.pool, prizes: [...settlement.prizes] };
    case "wait":
      return { kind: "wait", fees: [...settlement.fees] };
    case "wait_donations":
      return { kind: "wait_donations", donations: [...settlement.donations] };
    case "stop":
      return { kind: "stop", problem: settlement.problem };
    case "refunded":
      return { kind: "refunded" };
  }
}
