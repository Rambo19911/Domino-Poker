import { randomUUID } from "node:crypto";

import { cup } from "@domino-poker/shared";

import { askLightningSeats, type LightningOwners } from "../store/lightning.js";
import { eyeTeams, type EyeOwners } from "../teams/eyeTeams.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import { CupInvariantError, type CupInPlay, type CupPlayStore, type StageToOpen, type TableClaim, type TableToOpen } from "./CupPlayStore.js";
import type { CupTableInput } from "./CupTableHost.js";
import type { CupTables, CupTableSink } from "./CupTables.js";
import { failureKind } from "./failureKind.js";
import { settleCup, type SettlementDeps } from "./settleCup.js";

/**
 * Plays a cup from its start instant to the end of its final, and has its
 * money settled after it.
 *
 * It decides nothing. One pass (`conduct`) asks `cup.dueTransition` what is due
 * for every cup in play and has the store write what the pure decision says, in
 * one transaction guarded by the cup's revision: run twice, late, or after a
 * crash half way, a pass ends in the same rows. Passes come from the wake loop,
 * one at a time; a timer or an event only asks for a pass sooner (`wakeNow`).
 *
 * One conductor at a time. A process conducts only while it holds the lease in
 * the database (`cup_conductor`), which it renews on every pass and every
 * heartbeat. Another process serves views and registration, and takes the lease
 * over once it has run out. Every write a table makes names the deal attempt it
 * was opened with, so a host that lost its table to another writes nothing.
 *
 * Tables. Every pass opens each table of a running cup's stage that is not
 * complete and not hosted here: it first claims the table's next deal attempt
 * in the database, then opens it from what the database holds, from its
 * checkpoint if a round of it is saved. A process that has just started, or
 * taken the lease over, so rebuilds every table of every running cup. A
 * table's checkpoints and its result are written as they come, and a write
 * that fails is tried again until it succeeds: the table deals its next round
 * only when the round before is saved.
 *
 * Down. The time since anyone last renewed the lease is the time nobody
 * conducted the cups. Longer than `recoveryLimitMs`, and a running cup is
 * cancelled and refunded. While this process cannot renew for
 * `pauseAfterMs`, its tables are paused (`CupTableHost.pause`).
 *
 * Money. A cup that is finished or cancelled is settled by the pass that finds
 * it so (`settleCup`): the pass that ended the final or cancelled the cup asks
 * for that pass at once. A settlement that could not finish is taken up again
 * by every pass until it has.
 *
 * What lives only here is what a restart may lose: which tables this process
 * hosts, and how often something failed, for the logs.
 */

/**
 * How long after a failed write of a table it is tried again: the first failure
 * waits the first, and from the last on every one waits the last. A round's
 * result is on show for `roundPauseMs` anyway, so the first tries cost no time.
 */
export const TABLE_WRITE_RETRY_MS: readonly number[] = [250, 500, 1_000, 2_000, 5_000];

/** How long a lease runs past its last renewal: three heartbeats. A process that hangs longer loses it. */
export const LEASE_TTL_MS = 15_000;

/** How often the lease is renewed, whatever the wake loop does. */
export const HEARTBEAT_MS = 5_000;

/** A table that could not be opened is tried again after this, twice as long after every failure, up to the last. */
export const OPEN_RETRY_MS = { first: 2_000, last: 60_000 } as const;

export interface CupConductorDeps {
  readonly store: CupPlayStore;
  /** The wallet's two writes a settlement makes. */
  readonly money: SettlementDeps["money"];
  readonly tables: Pick<CupTables, "open" | "restore" | "checkpointSaved" | "dispose" | "pause" | "waitingFor" | "nudge" | "publicViews">;
  readonly clock: Clock;
  /** Timers: the hint at the start instant, the heartbeat, and one for each open table's retries. */
  readonly createScheduler: () => TurnTimerScheduler;
  /** Asks for a pass soon. Only a hint: the wake loop makes the passes. */
  readonly wakeNow: () => void;
  /** One line for each transition and each failure: the cup or the table, and the kind of failure. Never what a row held. */
  readonly log?: (line: string) => void;
  /** Who this process is to the lease. Unique for every process; a test may name it. */
  readonly owner?: string;
  /** Asked as a table is first opened; without it nobody plays with Lightning. */
  readonly lightningOwners?: LightningOwners | undefined;
  /** The same for Crystal Eye. */
  readonly eyeOwners?: EyeOwners | undefined;
  /** A round in which people chose something is over and written down. */
  readonly roundKept?: (() => void) | undefined;
}

interface OpenTable {
  readonly key: cup.TableKey;
  /** "cup/stage/table", as logs name the table. */
  readonly name: string;
  /** The deal attempt this process claimed for it: every write names it. */
  readonly dealAttempt: number;
  /** Times the next try of a write that failed. A table has one write under way at most. */
  readonly retry: TurnTimerScheduler;
  /** How many rounds of it are saved: what a lost `checkpointSaved` is told again. */
  savedRounds: number | undefined;
  /** Its result is written. */
  done: boolean;
  /** What it was found stuck on last, so that it is said once. */
  stuckOn: string | undefined;
  /** A write of it is under way or waits for its next try. */
  writing: boolean;
}

const nameOf = (key: cup.TableKey): string => `${key.cupId}/${key.stage}/${key.tableNo}`;

/** Failures are said at the first, second, fourth, eighth and so on: a failure that lasts is seen, and does not fill the log. */
const worthSaying = (failures: number): boolean => failures > 0 && (failures & (failures - 1)) === 0;

export class CupConductor {
  private readonly store: CupPlayStore;
  private readonly money: SettlementDeps["money"];
  private readonly tables: CupConductorDeps["tables"];
  private readonly clock: Clock;
  private readonly createScheduler: () => TurnTimerScheduler;
  private readonly wakeNow: () => void;
  private readonly log: (line: string) => void;
  /** Who this process is to the lease. */
  readonly owner: string;
  private readonly lightningOwners: LightningOwners | undefined;
  private readonly eyeOwners: EyeOwners | undefined;
  private readonly roundKept: () => void;
  private readonly startHint: TurnTimerScheduler;
  private readonly heartbeat: TurnTimerScheduler;
  /** The tables this process hosts, by name. */
  private readonly open = new Map<string, OpenTable>();
  /** Tables that could not be opened: how often, and when they are tried again. */
  private readonly unopened = new Map<string, { readonly failures: number; readonly retryAt: number }>();
  /** Cups stopped because their numbers did not match, as this process knows them: each is said once. */
  private readonly halted = new Set<string>();
  /** How many passes in a row found a cup's settlement waiting. */
  private readonly waiting = new Map<string, number>();
  /** The writes of tables, and renewals of the lease, that are under way. */
  private readonly writes = new Set<Promise<void>>();
  /** Whether this process held the lease when it last asked. */
  private held = false;
  /** The last instant this process renewed the lease. */
  private aliveAt: number | undefined;
  /** When anyone was alive before this process took the lease: whether a table's play had begun by then. */
  private downSince: number | undefined;
  /** A renewal found that nobody was alive for too long: the next pass cancels what is running. */
  private downTooLong = false;
  private paused = false;
  private leaseFailures = 0;
  private stopped = false;

  constructor(deps: CupConductorDeps) {
    this.store = deps.store;
    this.money = deps.money;
    this.tables = deps.tables;
    this.clock = deps.clock;
    this.createScheduler = deps.createScheduler;
    this.wakeNow = deps.wakeNow;
    this.log = deps.log ?? ((line) => console.error(line));
    this.owner = deps.owner ?? randomUUID();
    this.lightningOwners = deps.lightningOwners;
    this.eyeOwners = deps.eyeOwners;
    this.roundKept = deps.roundKept ?? (() => undefined);
    this.startHint = deps.createScheduler();
    this.heartbeat = deps.createScheduler();
  }

  /**
   * One pass: the lease, then every transition that is due for a cup in play,
   * the tables of every running cup that are not hosted here, and a look at
   * every table this process hosts. A cup that fails does not hold up the
   * others; the first failure is thrown when all have had their turn.
   */
  async conduct(): Promise<void> {
    await this.renew();
    if (!this.held) {
      return;
    }
    const failures: unknown[] = [];
    const inPlay = await this.store.cupsInPlay();
    // They come by start, so the first that has not started is the next to start.
    const next = inPlay.find((row) => row.cup.state === "check_in" && this.clock() < row.cup.startsAt);
    if (next !== undefined) {
      this.startHint.schedule(next.cup.startsAt, this.wakeNow);
    }
    const down = this.downTooLong ? "too_long" : "none";
    for (const row of inPlay) {
      if (this.stoppedEarlier(row)) {
        continue;
      }
      const now = this.clock();
      const due = cup.dueTransition(row.cup, now, row.stage, down);
      const unwritten = due.kind === "pay" || due.kind === "refund" ? "its money is not settled" : "nothing was written";
      this.closeTablesPast(row);
      await this.attempt(row.cup.id, unwritten, () => this.apply(due, now), failures);
      if (due.kind === "none" && this.hasUnhosted(row)) {
        await this.attempt(row.cup.id, "nothing was written", () => this.openTables(row.cup.id), failures);
      }
    }
    if (failures.length === 0) {
      this.downTooLong = false;
    }
    this.lookAtTables();
    if (failures.length > 0) {
      throw failures[0];
    }
  }

  /**
   * One settlement turn of one cup now, as a pass makes it: an admin's retry of
   * a settlement that waits. The same `settleCup`, so the same ledger keys and
   * the same guarded move of the cup; safe beside a pass of any server. Numbers
   * that do not fit stop the cup, as in a pass. Answers with the decision the
   * turn ended on, or `undefined` if the cup has no settlement due (moved on,
   * stopped, or not finished nor cancelled).
   */
  async settleNow(cupId: string): Promise<cup.Settlement | undefined> {
    const row = (await this.store.cupsInPlay()).find((candidate) => candidate.cup.id === cupId);
    if (row === undefined || row.halted !== null) {
      return undefined;
    }
    const due = cup.dueTransition(row.cup, this.clock(), row.stage, "none");
    if (due.kind !== "pay" && due.kind !== "refund") {
      return undefined;
    }
    const began = performance.now();
    let settled: cup.Settlement | undefined;
    const failures: unknown[] = [];
    await this.attempt(
      cupId,
      "its money is not settled",
      async () => {
        settled = await this.settle(due, () => `${Math.round(performance.now() - began)} ms`);
      },
      failures
    );
    if (failures.length > 0) {
      throw failures[0];
    }
    return settled;
  }

  /** Resolves when no write of a table is under way: before the database is closed, and for a test to wait on. */
  async settled(): Promise<void> {
    while (this.writes.size > 0) {
      await Promise.all(this.writes);
    }
  }

  /** Forgets every table and timer. The tables themselves are stopped by whoever owns the registry. */
  stop(): void {
    this.stopped = true;
    this.startHint.cancel();
    this.heartbeat.cancel();
    for (const table of this.open.values()) {
      table.retry.cancel();
    }
    this.open.clear();
  }

  /** Gives the lease up, so that another process may conduct at once. For a process that stops; a failure is only said. */
  async release(): Promise<void> {
    if (!this.held) {
      return;
    }
    this.held = false;
    await this.store.release(this.owner, this.clock()).catch((error: unknown) => this.log(`[cup] the conductor's lease was not given up (${failureKind(error)})`));
  }

  // ---- the lease ----

  /**
   * Takes or renews the lease, and the heartbeat after it. Held: this process
   * is alive now, its tables go on if they were paused, and a lease taken over
   * means every table hosted here may have been claimed elsewhere meanwhile.
   */
  private async renew(): Promise<void> {
    if (this.stopped) {
      return;
    }
    this.keepBeating();
    const now = this.clock();
    this.pauseIfDown(now);
    let lease: Awaited<ReturnType<CupPlayStore["lease"]>>;
    try {
      lease = await this.store.lease({ owner: this.owner, now, ttlMs: LEASE_TTL_MS });
    } catch (error) {
      this.leaseFailures += 1;
      if (worthSaying(this.leaseFailures)) {
        this.log(`[cup] the conductor's lease was not renewed (${failureKind(error)}), failure ${this.leaseFailures}`);
      }
      throw error;
    }
    this.leaseFailures = 0;
    if (!lease.held) {
      this.letGo("another server conducts the cups");
      return;
    }
    if (!lease.kept) {
      this.letGo("the lease was taken over");
      this.downSince = lease.aliveBefore;
    }
    this.held = true;
    this.aliveAt = now;
    this.setPaused(false);
    if (cup.outage(lease.aliveBefore, now) === "too_long") {
      this.downTooLong = true;
    }
  }

  /**
   * The heartbeat runs while this process hosts a table: then a time without
   * a renewal is a time its players were not safe, whatever the wake loop does.
   */
  private keepBeating(): void {
    if (this.open.size > 0 && !this.stopped) {
      this.heartbeat.schedule(this.clock() + HEARTBEAT_MS, () => this.beat());
    } else {
      this.heartbeat.cancel();
    }
  }

  /** The heartbeat: the lease is renewed even while no pass comes. Its failure is said by `renew`. */
  private beat(): void {
    const beating: Promise<void> = this.renew()
      .catch(() => undefined)
      .finally(() => this.writes.delete(beating));
    this.writes.add(beating);
  }

  /** The lease has not been renewed for `pauseAfterMs`: this process cannot save, and its tables are paused. */
  private pauseIfDown(now: number): void {
    if (this.held && this.open.size > 0 && this.aliveAt !== undefined && now - this.aliveAt >= cup.CUP_CONFIG.pauseAfterMs) {
      this.setPaused(true);
    }
  }

  private setPaused(paused: boolean): void {
    if (this.paused === paused) {
      return;
    }
    this.paused = paused;
    this.tables.pause(paused);
    this.log(paused ? `[cup] the database cannot be reached: the tables are paused` : `[cup] the database is reached again: the tables go on`);
  }

  /** This process conducts nothing now: every table it hosts is closed here. */
  private letGo(why: string): void {
    this.held = false;
    if (this.open.size > 0) {
      this.log(`[cup] ${why}: ${this.open.size} tables closed here`);
    }
    for (const table of [...this.open.values()]) {
      this.close(table);
    }
  }

  // ---- the cups ----

  /**
   * A cup that was stopped, by this process or by one before it: said once, and
   * left alone. The row is the truth: a stop an admin lifted is lifted here at
   * the next pass, which looks at the cup's numbers again.
   */
  private stoppedEarlier(row: CupInPlay): boolean {
    if (row.halted === null) {
      this.halted.delete(row.cup.id);
      return false;
    }
    if (!this.halted.has(row.cup.id)) {
      this.halted.add(row.cup.id);
      this.log(`[cup] ${row.cup.id}: STOPPED earlier, its numbers did not match. Nothing is done with it until someone has looked.`);
    }
    return true;
  }

  /** `unwritten` is what a cup that stops here is left with, for the line that says so. */
  private async attempt(cupId: string, unwritten: string, work: () => Promise<void>, failures: unknown[]): Promise<void> {
    try {
      await work();
    } catch (error) {
      if (!(error instanceof CupInvariantError)) {
        failures.push(error);
        return;
      }
      this.halted.add(cupId);
      this.log(`[cup] ${cupId}: STOPPED, ${unwritten}: ${error.problem}. The cup stays as it is until someone has looked.`);
      await this.store.halt(cupId, error.problem).catch((failure: unknown) => this.log(`[cup] ${cupId}: the stop was not saved (${failureKind(failure)})`));
    }
  }

  private async apply(due: cup.Transition, now: number): Promise<void> {
    const began = performance.now();
    const took = (): string => `${Math.round(performance.now() - began)} ms`;
    if (due.kind === "start") {
      const decision = await this.store.start({ cupId: due.cupId, rev: due.rev, decide: (facts) => cup.decideStart({ ...facts, now }) });
      if (decision?.kind === "run") {
        this.log(`[cup] ${due.cupId}: started with a field of ${decision.players.length}, ${decision.noShows.length} did not check in (${took()})`);
        await this.openTables(due.cupId);
      } else if (decision !== undefined) {
        this.log(`[cup] ${due.cupId}: cancelled at its start, ${decision.reason} (${took()})`);
        // Its fees go back in the pass that follows.
        this.wakeNow();
      }
    }
    if (due.kind === "end_stage") {
      const decision = await this.store.endStage({
        cupId: due.cupId,
        rev: due.rev,
        stage: due.stage,
        at: now,
        decide: (facts) => cup.decideStageEnd({ ...facts, now })
      });
      if (decision === undefined) {
        return;
      }
      this.closeTablesOf(due.cupId);
      if (decision.kind === "advance") {
        this.log(`[cup] ${due.cupId}: stage ${due.stage} is over, ${decision.advancers.length} go on (${took()})`);
        await this.openTables(due.cupId);
      } else {
        this.log(`[cup] ${due.cupId}: the final is over, the cup is finished (${took()})`);
        // Its prizes are paid in the pass that follows.
        this.wakeNow();
      }
    }
    if (due.kind === "cancel" && (await this.store.cancel(due))) {
      this.closeTablesOf(due.cupId);
      this.log(`[cup] ${due.cupId}: cancelled, ${due.reason} (${took()})`);
      // Its fees go back in the pass that follows.
      this.wakeNow();
    }
    if (due.kind === "pay" || due.kind === "refund") {
      await this.settle(due, took);
    }
  }

  private async settle(due: Extract<cup.Transition, { kind: "pay" | "refund" }>, took: () => string): Promise<cup.Settlement | undefined> {
    const settled = await settleCup({ store: this.store, money: this.money, log: this.log }, due);
    if (settled?.kind === "paid") {
      this.log(`[cup] ${due.cupId}: paid, a pool of ${settled.pool} to its four finalists (${took()})`);
    } else if (settled?.kind === "refunded") {
      this.log(`[cup] ${due.cupId}: refunded, every fee ${settled.gaveBack === true ? "and donation " : ""}is returned (${took()})`);
    }
    const waits = settled?.kind === "wait" || settled?.kind === "wait_donations";
    const passes = waits ? (this.waiting.get(due.cupId) ?? 0) + 1 : 0;
    this.waiting.set(due.cupId, passes);
    if (settled?.kind === "wait" && worthSaying(passes)) {
      this.log(`[cup] ${due.cupId}: not paid yet, fees held by registrations that stopped half way: ${settled.fees.length} (pass ${passes})`);
    }
    if (settled?.kind === "wait_donations" && worthSaying(passes)) {
      this.log(`[cup] ${due.cupId}: ${due.kind === "pay" ? "not paid yet" : "not refunded yet"}, donations still to go back: ${settled.donations.length} (pass ${passes})`);
    }
    if (settled?.kind === "paid" || settled?.kind === "refunded") {
      // The cup is over: the pass that follows creates the next one, if it is not there yet.
      this.wakeNow();
    }
    return settled;
  }

  // ---- the tables ----

  /**
   * Closes the tables hosted here of a stage the cup has left, as when another
   * process ended it or cancelled the cup: their accounts are free for what follows.
   */
  private closeTablesPast(row: CupInPlay): void {
    for (const table of [...this.open.values()]) {
      if (table.key.cupId === row.cup.id && table.key.stage !== row.stage?.index) {
        this.close(table);
      }
    }
  }

  /** Whether a running cup's stage has a table that is neither complete nor hosted here. */
  private hasUnhosted(row: CupInPlay): boolean {
    const { stage } = row;
    if (row.cup.state !== "running" || stage === undefined) {
      return false;
    }
    const hosted = [...this.open.values()].filter((table) => table.key.cupId === row.cup.id && table.key.stage === stage.index && !table.done).length;
    return hosted < stage.tables - stage.complete;
  }

  /** Claims and opens every table of the stage the cup is in that is not complete and not hosted here. */
  private async openTables(cupId: string): Promise<void> {
    const stage = await this.store.stageToOpen(cupId);
    for (const table of stage?.tables ?? []) {
      const key: cup.TableKey = { cupId, stage: stage!.stage.index, tableNo: table.table.tableNo };
      const name = nameOf(key);
      const now = this.clock();
      if (this.open.has(name) || (this.unopened.get(name)?.retryAt ?? now) > now) {
        continue;
      }
      try {
        await this.openTable(stage!, table, key);
        this.unopened.delete(name);
      } catch (error) {
        if (error instanceof CupInvariantError) {
          throw error;
        }
        const failures = (this.unopened.get(name)?.failures ?? 0) + 1;
        const wait = Math.min(OPEN_RETRY_MS.first * 2 ** (failures - 1), OPEN_RETRY_MS.last);
        this.unopened.set(name, { failures, retryAt: now + wait });
        if (worthSaying(failures)) {
          this.log(`[cup] table ${name}: not opened (${failureKind(error)}), failure ${failures}`);
        }
      }
    }
  }

  /**
   * Claims the table's next deal attempt, then opens it as `cup.tableOpening`
   * says. A claim that finds the table moved on (opened elsewhere, complete, or
   * the lease lost) opens nothing.
   */
  private async openTable(stage: StageToOpen, table: TableToOpen, key: cup.TableKey): Promise<void> {
    const openedBefore = table.dealAttempt > 0;
    // Asked once: a table that was opened before keeps what was written then, and one that a release opened which did not ask has nothing.
    const playedWith = openedBefore ? {} : await this.playedWith(table);
    const claimed = await this.store.claimTable(key, { seen: table.dealAttempt, owner: this.owner, ...playedWith });
    if (claimed === undefined) {
      return;
    }
    const opening = cup.tableOpening({
      openedBefore,
      checkpoint: claimed.checkpoint !== undefined,
      stageStartsAt: stage.startsAt,
      downSince: this.downSince,
      now: this.clock()
    });
    const input: CupTableInput = {
      cupId: stage.cupId,
      table: table.table,
      masterSeed: stage.masterSeed,
      displayNames: table.displayNames,
      avatars: table.avatars,
      publicKeys: table.publicKeys,
      ...(table.patrons !== undefined ? { patrons: table.patrons } : {}),
      dealAttempt: claimed.dealAttempt,
      rounds: stage.stage.rounds,
      ...(claimed.lightningSeats?.length ? { lightningSeats: claimed.lightningSeats } : {}),
      eyeTeams: claimed.eyeTeams,
      startsAt: opening.kind === "start" ? opening.startsAt : stage.startsAt
    };
    const opened: OpenTable = {
      key,
      name: nameOf(key),
      dealAttempt: claimed.dealAttempt,
      retry: this.createScheduler(),
      savedRounds: undefined,
      done: false,
      stuckOn: undefined,
      writing: false
    };
    const sink = this.sinkOf(opened);
    const watchers = stage.stage.rule === "final" ? { watchers: "unlimited" as const } : {};
    if (opening.kind === "checkpoint") {
      this.tables.restore(input, claimed.checkpoint, sink, watchers);
    } else {
      this.tables.open(input, sink, openedBefore ? { ...watchers, openedBefore } : watchers);
    }
    this.open.set(opened.name, opened);
    if (this.open.size === 1) {
      this.keepBeating();
    }
    if (this.paused) {
      this.tables.pause(true);
    }
    if (openedBefore) {
      const how = opening.kind === "checkpoint" ? "from its last saved round" : input.startsAt > this.clock() ? "counting down" : "round 1 dealt anew";
      this.log(`[cup] table ${opened.name}: opened again, ${how}, deal attempt ${claimed.dealAttempt}`);
    }
  }

  /** Which of the table's people play with Lightning and which with Crystal Eye, asked now. */
  private async playedWith({ table }: TableToOpen): Promise<Pick<TableClaim, "lightningSeats" | "eyeTeams">> {
    const accounts = table.seats.map((seat) => (seat.kind === "user" ? seat.userId : undefined));
    const [lightningSeats, teamOf] = await Promise.all([
      this.lightningOwners && askLightningSeats(accounts, this.lightningOwners),
      this.eyeOwners?.(accounts.filter((userId) => userId !== undefined))
    ]);
    return { lightningSeats, eyeTeams: teamOf && eyeTeams(accounts, teamOf) };
  }

  private sinkOf(opened: OpenTable): CupTableSink {
    const { key, dealAttempt } = opened;
    return {
      onCheckpoint: (checkpoint, played) => {
        const rounds = checkpoint.rounds.length;
        const json = JSON.stringify(checkpoint);
        this.write(opened, "checkpoint", () => this.store.saveCheckpoint(key, dealAttempt, rounds, json, played), () => {
          opened.savedRounds = rounds;
          this.tables.checkpointSaved(key, rounds);
          this.roundKept();
        });
      },
      onResult: (result, played) => {
        // Asked now, not when it is written: a seat can still be taken back while the write waits for its next try.
        const away = this.onAutopilot(key);
        const seats = cup.seatScores(result.ranking).map((seat) => ({ ...seat, away: away.includes(seat.seat) }));
        const saved = { rounds: result.rounds.length, seats, at: this.clock(), played };
        this.write(opened, "result", () => this.store.saveResult(key, dealAttempt, saved), () => {
          opened.done = true;
          this.roundKept();
          // The stage may be over now: the pass that follows finds out.
          this.wakeNow();
        });
      }
    };
  }

  /** The people's seats the autopilot plays at a table hosted here, as everyone at the table is shown it. */
  private onAutopilot(key: cup.TableKey): readonly cup.SeatNo[] {
    const shown = this.tables.publicViews(key.cupId).find(({ view }) => nameOf(view) === nameOf(key));
    return (shown?.view.seats ?? []).flatMap((seat) => (seat.kind === "user" && seat.control === "autopilot" ? [seat.seat] : []));
  }

  /**
   * Writes for a table until the write succeeds, then calls `saved`. A failure
   * is tried again after a wait, and said now and then. A write the database
   * refuses because the table was claimed again elsewhere closes the table here.
   */
  private write(table: OpenTable, kind: "checkpoint" | "result", save: () => Promise<boolean>, saved: () => void, failures = 0): void {
    table.writing = true;
    const writing: Promise<void> = save()
      .then(
        (written) => {
          if (this.open.get(table.name) !== table) {
            return;
          }
          table.writing = false;
          if (written) {
            saved();
            return;
          }
          this.log(`[cup] table ${table.name}: its ${kind} was not written, the table was opened again elsewhere; closed here`);
          this.close(table);
        },
        (error: unknown) => {
          // A table that was closed meanwhile, or a conductor that was stopped: nothing is tried again.
          if (this.open.get(table.name) !== table) {
            return;
          }
          if (worthSaying(failures + 1)) {
            this.log(`[cup] table ${table.name}: ${kind} not saved (${failureKind(error)}), failure ${failures + 1}`);
          }
          const wait = TABLE_WRITE_RETRY_MS[Math.min(failures, TABLE_WRITE_RETRY_MS.length - 1)]!;
          table.retry.schedule(this.clock() + wait, () => this.write(table, kind, save, saved, failures + 1));
        }
      )
      .catch((error: unknown) => this.log(`[cup] table ${table.name}: after its ${kind} was saved (${failureKind(error)})`))
      .finally(() => this.writes.delete(writing));
    this.writes.add(writing);
  }

  /**
   * Every table hosted here that is past what it waits for by more than the
   * margin is said once and moved on: a lost `checkpointSaved` is said again,
   * anything else the table does itself (`nudge`). A checkpoint that is not
   * saved yet is the write's to finish, not a stuck table.
   */
  private lookAtTables(): void {
    const now = this.clock();
    for (const table of [...this.open.values()]) {
      const wait = this.tables.waitingFor(table.key);
      if (wait === undefined || !cup.isStalled(wait, now) || (wait.kind === "checkpoint" && (table.writing || table.savedRounds === undefined))) {
        continue;
      }
      const on = `${wait.kind}@${wait.at}`;
      const first = table.stuckOn !== on;
      table.stuckOn = on;
      if (first) {
        this.log(`[cup] table ${table.name}: stuck ${Math.round((now - wait.at) / 1_000)} s past its ${wait.kind}, moved on`);
      }
      try {
        if (wait.kind === "checkpoint") {
          this.tables.checkpointSaved(table.key, table.savedRounds!);
        } else {
          this.tables.nudge(table.key);
        }
      } catch (error) {
        // Said with the first try only: a table that cannot be moved on is tried on every pass, and said once.
        if (first) {
          this.log(`[cup] table ${table.name}: could not be moved on (${failureKind(error)})`);
        }
      }
    }
  }

  private close(table: OpenTable): void {
    table.retry.cancel();
    this.open.delete(table.name);
    this.tables.dispose(table.key);
  }

  /**
   * Closes the tables of a cup whose stage is over, or that was cancelled, here
   * and in the registry: their accounts are free for the next stage. The tables
   * a cup has open are those of the one stage it is in.
   */
  private closeTablesOf(cupId: string): void {
    for (const table of [...this.open.values()]) {
      if (table.key.cupId === cupId) {
        this.close(table);
      }
    }
  }
}
