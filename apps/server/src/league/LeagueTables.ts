import { cup, league } from "@domino-poker/shared";

import { TABLE_WRITE_RETRY_MS } from "../cup/CupConductor.js";
import { failureKind } from "../cup/failureKind.js";
import type { Pace } from "../rooms/pacing.js";
import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import type { LeagueDay, LeagueStore, RunSave, RunStart } from "./LeagueStore.js";
import { LeagueTable, type LeagueTableCommand, type LeagueTableOutcome, type LeagueTableView, type OpenRun } from "./LeagueTable.js";

/** How the game of an account on a day stands, as all its devices are told it. */
export type LeagueStanding =
  | { readonly status: "playing"; readonly day: string; readonly view: LeagueTableView }
  /** Without points the day was over first: it counts 0. */
  | { readonly status: "over"; readonly day: string; readonly points?: number };

export interface LeagueTablesDeps {
  readonly clock: Clock;
  /** Two for each table: its tempo, and the wait before it is opened again. */
  readonly createScheduler: () => TurnTimerScheduler;
  readonly pace: Pace;
  readonly saveRun: LeagueStore["saveRun"];
  /** For all devices of the account, but never with its id. Must not throw. */
  readonly tell: (userId: string, standing: LeagueStanding) => void;
  /** The table is lost: whoever is asked reads the run and calls `open` or `close`. Rejects when it can not be read, and is asked again later. */
  readonly reopen: (userId: string) => Promise<void>;
  readonly log: (line: string) => void;
}

/** An account and its game of the day. Without a table it waits to be opened again. */
interface Seat {
  readonly run: OpenRun;
  readonly retry: TurnTimerScheduler;
  table?: LeagueTable | undefined;
  /** How often in a row something failed, until the database answers a save. */
  failures: number;
}

/** How long to wait after so many failures in a row: longer each time, up to some seconds. */
export const waitAfter = (failures: number): number => TABLE_WRITE_RETRY_MS[Math.min(failures, TABLE_WRITE_RETRY_MS.length) - 1]!;

/** The tables of this server: one for an account, whatever the number of its devices. */
export class LeagueTables {
  private readonly seats = new Map<string, Seat>();
  private readonly saves = new Set<Promise<unknown>>();

  constructor(private readonly deps: LeagueTablesDeps) {}

  /** Whether the account has a game here, also while its table waits to be opened again. */
  has(userId: string): boolean {
    return this.seats.has(userId);
  }

  /** The table as it stands; nothing while it waits to be opened again. */
  standing(userId: string): LeagueStanding | undefined {
    const seat = this.seats.get(userId);
    return seat?.table && { status: "playing", day: seat.run.day, view: seat.table.view() };
  }

  /** Opens the table of a run, in place of the one that is there. Throws, and changes nothing, when the run is no game of its day. */
  open(run: OpenRun, day: LeagueDay): LeagueStanding {
    const { clock, createScheduler, pace } = this.deps;
    const seat: Seat = { run, retry: createScheduler(), failures: this.seats.get(run.userId)?.failures ?? 0 };
    const table = new LeagueTable(run, day, {
      clock,
      scheduler: createScheduler(),
      pace: { ...pace, roundPauseMs: cup.CUP_CONFIG.roundPauseMs },
      saveRun: (save) => this.save(seat, save),
      onShown: (view) => this.show(seat, view),
      onLost: (error) => this.lose(seat, error)
    });
    seat.table = table;
    this.close(run.userId);
    this.seats.set(run.userId, seat);
    return { status: "playing", day: run.day, view: table.view() };
  }

  async command(userId: string, command: LeagueTableCommand): Promise<LeagueTableOutcome> {
    return this.seats.get(userId)?.table?.command(command) ?? { ok: false, reason: "closed" };
  }

  /** Forgets the table and tells nobody. The run stays as it is saved. */
  close(userId: string): void {
    const seat = this.seats.get(userId);
    seat?.table?.dispose();
    seat?.retry.cancel();
    this.seats.delete(userId);
  }

  /** Closes the tables of the days before this one, and gives their runs. */
  closeBefore(day: string): readonly RunStart[] {
    const past = [...this.seats.values()].map(({ run }) => run).filter((run) => run.day < day);
    for (const { userId } of past) this.close(userId);
    return past;
  }

  /** Closes every table. Ends when nothing is being saved any more. */
  async stop(): Promise<void> {
    for (const userId of [...this.seats.keys()]) this.close(userId);
    await Promise.allSettled(this.saves);
  }

  private save(seat: Seat, save: RunSave): Promise<boolean> {
    const saving = this.saveInTime(seat, save);
    this.saves.add(saving);
    const forget = (): boolean => this.saves.delete(saving);
    saving.then(forget, forget);
    return saving;
  }

  /** What is done after the day does not count, also when it comes before the timer of midnight. */
  private async saveInTime(seat: Seat, save: RunSave): Promise<boolean> {
    if (league.dayOf(this.deps.clock()) !== save.day) return false;
    const isSaved = await this.deps.saveRun(save);
    seat.failures = 0;
    return isSaved;
  }

  private show({ run: { userId, day } }: Seat, view: LeagueTableView): void {
    this.deps.tell(userId, { status: "playing", day, view });
    if (view.phase !== "gameEnd") return;
    this.close(userId);
    this.deps.tell(userId, { status: "over", day, points: view.players[0]!.totalScore });
  }

  /** Without an error somebody else has gone on, and the run is read at once. A database that is away is left alone for a moment. */
  private lose(seat: Seat, error: unknown): void {
    seat.table = undefined;
    if (error === undefined) return this.reopen(seat);
    seat.failures += 1;
    if (seat.failures === 1) this.deps.log(`[league] a table is closed and will be opened again (${failureKind(error)})`);
    seat.retry.schedule(this.deps.clock() + waitAfter(seat.failures), () => this.reopen(seat));
  }

  private reopen(seat: Seat): void {
    this.deps.reopen(seat.run.userId).catch((error: unknown) => {
      if (this.seats.get(seat.run.userId) === seat) this.lose(seat, error);
    });
  }
}
