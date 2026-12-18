import { cup } from "@domino-poker/shared";

import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import { CupInvariantError, type CupPlayStore, type StageToOpen, type TableToOpen } from "./CupPlayStore.js";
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
 * Tables. After the transaction that drew a stage has committed, the stage is
 * read back from the database and its tables are opened from what was read, so
 * a table is never opened with anything the database does not hold. A table's
 * checkpoints and its result are written as they come, each table's own rows,
 * and a write that fails is tried again until it succeeds: the table deals its
 * next round only when the round before is saved.
 *
 * Money. A cup that is finished or cancelled is settled by the pass that finds
 * it so (`settleCup`): the pass that ended the final or cancelled the cup asks
 * for that pass at once. A settlement that could not finish is taken up again
 * by every pass until it has.
 *
 * What lives only here is what a restart must not carry over: which tables this
 * process has open, which drawn stage it still has to open, and which cup it
 * has stopped because its numbers did not match.
 */

/**
 * How long after a failed write of a table it is tried again: the first failure
 * waits the first, and from the last on every one waits the last. A round's
 * result is on show for `roundPauseMs` anyway, so the first tries cost no time.
 */
export const TABLE_WRITE_RETRY_MS: readonly number[] = [250, 500, 1_000, 2_000, 5_000];

export interface CupConductorDeps {
  readonly store: CupPlayStore;
  /** The wallet's two writes a settlement makes. */
  readonly money: SettlementDeps["money"];
  readonly tables: Pick<CupTables, "open" | "checkpointSaved" | "dispose">;
  readonly clock: Clock;
  /** One timer for the hint at the start instant, and one for each open table's retries. */
  readonly createScheduler: () => TurnTimerScheduler;
  /** Asks for a pass soon. Only a hint: the wake loop makes the passes. */
  readonly wakeNow: () => void;
  /** One line for each transition and each failure: the cup or the table, and the kind of failure. Never what a row held. */
  readonly log?: (line: string) => void;
}

interface OpenTable {
  readonly key: cup.TableKey;
  /** "cup/stage/table", as logs name the table. */
  readonly name: string;
  /** Times the next try of a write that failed. A table has one write under way at most. */
  readonly retry: TurnTimerScheduler;
}

const nameOf = (key: cup.TableKey): string => `${key.cupId}/${key.stage}/${key.tableNo}`;

export class CupConductor {
  private readonly store: CupPlayStore;
  private readonly money: SettlementDeps["money"];
  private readonly tables: CupConductorDeps["tables"];
  private readonly clock: Clock;
  private readonly createScheduler: () => TurnTimerScheduler;
  private readonly wakeNow: () => void;
  private readonly log: (line: string) => void;
  private readonly startHint: TurnTimerScheduler;
  /** The tables this process has open, by name. */
  private readonly open = new Map<string, OpenTable>();
  /** Cups whose current stage was drawn here and whose tables are not all open yet. */
  private readonly toOpen = new Set<string>();
  /** Cups stopped here because their numbers did not match. */
  private readonly halted = new Set<string>();
  /** The writes of tables that are under way. */
  private readonly writes = new Set<Promise<void>>();

  constructor(deps: CupConductorDeps) {
    this.store = deps.store;
    this.money = deps.money;
    this.tables = deps.tables;
    this.clock = deps.clock;
    this.createScheduler = deps.createScheduler;
    this.wakeNow = deps.wakeNow;
    this.log = deps.log ?? ((line) => console.error(line));
    this.startHint = deps.createScheduler();
  }

  /**
   * One pass: every transition that is due for a cup in play, then the tables
   * of every stage drawn here that are not open yet. A cup that fails does not
   * hold up the others; the first failure is thrown when all have had their turn.
   */
  async conduct(): Promise<void> {
    const failures: unknown[] = [];
    const inPlay = await this.store.cupsInPlay();
    // They come by start, so the first that has not started is the next to start.
    const next = inPlay.find((row) => row.cup.state === "check_in" && this.clock() < row.cup.startsAt);
    if (next !== undefined) {
      this.startHint.schedule(next.cup.startsAt, this.wakeNow);
    }
    for (const { cup: row, stage } of inPlay) {
      const now = this.clock();
      const due = cup.dueTransition(row, now, stage);
      const unwritten = due.kind === "pay" || due.kind === "refund" ? "its money is not settled" : "nothing was written";
      await this.attempt(row.id, unwritten, () => this.apply(due, now), failures);
    }
    for (const cupId of [...this.toOpen]) {
      await this.attempt(cupId, "nothing was written", () => this.openStage(cupId), failures);
    }
    if (failures.length > 0) {
      throw failures[0];
    }
  }

  /** Resolves when no write of a table is under way: before the database is closed, and for a test to wait on. */
  async settled(): Promise<void> {
    while (this.writes.size > 0) {
      await Promise.all(this.writes);
    }
  }

  /** Forgets every table and timer. The tables themselves are stopped by whoever owns the registry. */
  stop(): void {
    this.startHint.cancel();
    for (const table of this.open.values()) {
      table.retry.cancel();
    }
    this.open.clear();
  }

  /** `unwritten` is what a cup that stops here is left with, for the line that says so. */
  private async attempt(cupId: string, unwritten: string, work: () => Promise<void>, failures: unknown[]): Promise<void> {
    if (this.halted.has(cupId)) {
      return;
    }
    try {
      await work();
    } catch (error) {
      if (error instanceof CupInvariantError) {
        this.halted.add(cupId);
        this.log(`[cup] ${cupId}: STOPPED, ${unwritten}: ${error.problem}. The cup stays as it is until the server is restarted.`);
        return;
      }
      failures.push(error);
    }
  }

  private async apply(due: cup.Transition, now: number): Promise<void> {
    const began = performance.now();
    const took = (): string => `${Math.round(performance.now() - began)} ms`;
    if (due.kind === "start") {
      const decision = await this.store.start({ cupId: due.cupId, rev: due.rev, decide: (facts) => cup.decideStart({ ...facts, now }) });
      if (decision?.kind === "run") {
        this.toOpen.add(due.cupId);
        this.log(`[cup] ${due.cupId}: started with a field of ${decision.players.length}, ${decision.noShows.length} did not check in (${took()})`);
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
      this.closeStage(due.cupId);
      if (decision.kind === "advance") {
        this.toOpen.add(due.cupId);
        this.log(`[cup] ${due.cupId}: stage ${due.stage} is over, ${decision.advancers.length} go on (${took()})`);
      } else {
        this.log(`[cup] ${due.cupId}: the final is over, the cup is finished (${took()})`);
        // Its prizes are paid in the pass that follows.
        this.wakeNow();
      }
    }
    if (due.kind === "pay" || due.kind === "refund") {
      const settled = await settleCup({ store: this.store, money: this.money, log: this.log }, due);
      if (settled?.kind === "paid") {
        this.log(`[cup] ${due.cupId}: paid, a pool of ${settled.pool} to its four finalists (${took()})`);
      } else if (settled?.kind === "refunded") {
        this.log(`[cup] ${due.cupId}: refunded, every fee is returned (${took()})`);
      } else if (settled?.kind === "wait") {
        this.log(`[cup] ${due.cupId}: not paid yet, fees held by registrations that stopped half way: ${settled.unsettled}`);
      }
      if (settled?.kind === "paid" || settled?.kind === "refunded") {
        // The cup is over: the pass that follows creates the next one, if it is not there yet.
        this.wakeNow();
      }
    }
  }

  /** Opens the tables of the stage the cup is in, from what the database holds of them. */
  private async openStage(cupId: string): Promise<void> {
    const stage = await this.store.stageToOpen(cupId);
    let unopened = 0;
    for (const table of stage?.tables ?? []) {
      const key: cup.TableKey = { cupId, stage: stage!.stage.index, tableNo: table.table.tableNo };
      if (this.open.has(nameOf(key))) {
        continue;
      }
      try {
        this.openTable(stage!, table, key);
      } catch (error) {
        unopened += 1;
        this.log(`[cup] table ${nameOf(key)}: not opened (${failureKind(error)})`);
      }
    }
    if (unopened === 0) {
      this.toOpen.delete(cupId);
    }
  }

  private openTable(stage: StageToOpen, table: TableToOpen, key: cup.TableKey): void {
    const input: CupTableInput = {
      cupId: stage.cupId,
      table: table.table,
      masterSeed: stage.masterSeed,
      displayNames: table.displayNames,
      dealAttempt: table.dealAttempt,
      rounds: stage.stage.rounds,
      startsAt: stage.startsAt
    };
    const opened: OpenTable = { key, name: nameOf(key), retry: this.createScheduler() };
    const sink: CupTableSink = {
      onCheckpoint: (checkpoint) => {
        const rounds = checkpoint.rounds.length;
        const json = JSON.stringify(checkpoint);
        this.write(
          opened,
          "checkpoint",
          async () => {
            await this.store.saveCheckpoint(key, table.dealAttempt, rounds, json);
          },
          () => this.tables.checkpointSaved(key, rounds)
        );
      },
      onResult: (result) => {
        const saved = { rounds: result.rounds.length, seats: cup.seatScores(result.ranking), at: this.clock() };
        // The stage may be over now: the pass that follows finds out.
        this.write(
          opened,
          "result",
          async () => {
            await this.store.saveResult(key, table.dealAttempt, saved);
          },
          this.wakeNow
        );
      }
    };
    this.tables.open(input, sink, stage.stage.rule === "final" ? { watchers: "unlimited" } : {});
    this.open.set(opened.name, opened);
  }

  /**
   * Writes for a table until the write succeeds, then calls `saved`. Each
   * failure is logged by table and kind and tried again after a wait.
   */
  private write(table: OpenTable, kind: "checkpoint" | "result", save: () => Promise<void>, saved: () => void, failures = 0): void {
    const writing: Promise<void> = save()
      .then(saved, (error: unknown) => {
        // A table that was closed meanwhile, or a conductor that was stopped: nothing is tried again.
        if (this.open.get(table.name) !== table) {
          return;
        }
        this.log(`[cup] table ${table.name}: ${kind} not saved (${failureKind(error)}), failure ${failures + 1}`);
        const wait = TABLE_WRITE_RETRY_MS[Math.min(failures, TABLE_WRITE_RETRY_MS.length - 1)]!;
        table.retry.schedule(this.clock() + wait, () => this.write(table, kind, save, saved, failures + 1));
      })
      .catch((error: unknown) => this.log(`[cup] table ${table.name}: after its ${kind} was saved (${failureKind(error)})`))
      .finally(() => this.writes.delete(writing));
    this.writes.add(writing);
  }

  /**
   * Closes the tables of a cup whose stage is over, here and in the registry:
   * their accounts are free for the next stage. The tables a cup has open are
   * those of the one stage it is in.
   */
  private closeStage(cupId: string): void {
    for (const table of [...this.open.values()]) {
      if (table.key.cupId === cupId) {
        this.open.delete(table.name);
        this.tables.dispose(table.key);
      }
    }
  }
}
