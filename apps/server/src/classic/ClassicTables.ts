import type { ClassicEvent } from "@domino-poker/core/classic";
import type { classic } from "@domino-poker/shared";

import type { Clock, TurnTimerScheduler } from "../timers/TurnTimerScheduler.js";
import type { ClassicMatches, MatchStart, SeatMove, TableHost } from "./classicMatches.js";
import { matchRecord } from "./classicRecord.js";
import { openTable, tableStep, wakeAt, type Control, type Table, type TableInput, type TableRefusal, type TableStep, type TableTimes } from "./classicTable.js";
import { tableView } from "./classicTableView.js";
import type { MatchRecord, PlannedPayout } from "./ClassicStore.js";
import type { Seat, Seats } from "./room.js";
import { mapSeats } from "./roomParts.js";
import type { MatchPlayer } from "./roomEvents.js";
import { lightningSeed } from "../store/lightning.js";

/**
 * The live tables of this process (design 02, "ClassicTable"): one per room,
 * its current match or its last, each with its own timer. What a table does is
 * `tableStep`'s to decide; this carries it out: it keeps the table, tells the
 * room's people what happened, sets the timer for when the table next wakes,
 * and tells the room when the match is over.
 *
 * Nothing here runs on its own: the rooms call in from their queues, and a
 * timer that fires queues its wake-up in the room's queue (`TableHost.queue`).
 * So a table changes only in its room's queue, one change at a time.
 */

export interface ClassicTablesDeps {
  readonly host: TableHost;
  readonly clock: Clock;
  readonly createScheduler: () => TurnTimerScheduler;
  readonly times: TableTimes;
}

interface LiveTable {
  readonly roomId: string;
  readonly players: Seats<MatchPlayer>;
  readonly timer: TurnTimerScheduler;
  table: Table;
}

export class ClassicTables implements ClassicMatches {
  private readonly tables = new Map<string, LiveTable>();
  /** Each room's current or last match. */
  private readonly lastOf = new Map<string, string>();

  constructor(private readonly deps: ClassicTablesDeps) {}

  start(match: MatchStart): void {
    this.forget(match.roomId);
    const controls = mapSeats(match.players, (player): Control => (player.kind === "human" ? "player" : "bot"));
    const { seed, target, lightningSeats = [] } = match;
    const setup = { seed, target, ...(lightningSeats.length > 0 ? { lightning: { seed: lightningSeed(seed), seats: lightningSeats } } : {}) };
    const opened = openTable({ matchId: match.matchId, setup, controls }, this.deps.clock(), this.deps.times);
    const live: LiveTable = { roomId: match.roomId, players: match.players, timer: this.deps.createScheduler(), table: opened.table };
    this.tables.set(match.matchId, live);
    this.lastOf.set(match.roomId, match.matchId);
    this.after(live, opened, true);
  }

  botTakesOver(matchId: string, seat: Seat): void {
    this.input(matchId, { type: "CONTROL", seat, control: "bot" });
  }

  autopilot(matchId: string, seat: Seat, on: boolean): void {
    this.input(matchId, { type: "CONTROL", seat, control: on ? "away" : "player" });
  }

  cancel(matchId: string): void {
    this.drop(matchId);
  }

  play(matchId: string, seat: Seat, move: SeatMove): TableRefusal | "not_playing" | undefined {
    const step = this.input(matchId, { type: "PLAY", seat, ...move });
    return step === undefined ? "not_playing" : step.refusal;
  }

  active(matchId: string, seat: Seat): void {
    this.input(matchId, { type: "ACTIVE", seat });
  }

  view(matchId: string, seat: Seat | null): classic.ClassicTableView | undefined {
    const live = this.tables.get(matchId);
    return live === undefined ? undefined : tableView(live.table, seat);
  }

  record(matchId: string, payouts: readonly PlannedPayout[]): MatchRecord | undefined {
    const live = this.tables.get(matchId);
    return live === undefined ? undefined : matchRecord(live.table, live.players, payouts);
  }

  forget(roomId: string): void {
    const matchId = this.lastOf.get(roomId);
    if (matchId !== undefined) {
      this.drop(matchId);
    }
  }

  /** How many tables this process holds. */
  get size(): number {
    return this.tables.size;
  }

  private drop(matchId: string): void {
    const live = this.tables.get(matchId);
    if (live === undefined) {
      return;
    }
    live.timer.cancel();
    this.tables.delete(matchId);
    this.lastOf.delete(live.roomId);
  }

  private input(matchId: string, input: TableInput): TableStep | undefined {
    const live = this.tables.get(matchId);
    if (live === undefined) {
      return undefined;
    }
    const step = tableStep(live.table, input, this.deps.clock(), this.deps.times);
    // Nothing happened (a refused move, a wake-up too early) unless the table is a new one.
    this.after(live, step, step.table !== live.table);
    return step;
  }

  /** The table is now `step.table`: everyone is told if it `changed`, the timer is set, and the room hears of the end. */
  private after(live: LiveTable, step: TableStep, changed: boolean): void {
    live.table = step.table;
    if (changed) {
      this.tell(live, step.events);
    }
    for (const event of step.events) {
      if (event.type === "ROUND_ENDED") {
        this.deps.host.roundOver(live.roomId, event.round);
      }
    }
    const matchId = step.table.matchId;
    const due = wakeAt(step.table);
    if (due === null) {
      live.timer.cancel();
    } else {
      live.timer.schedule(due, () => this.deps.host.queue(live.roomId, () => this.input(matchId, { type: "WAKE" })));
    }
    const ended = step.events.find((event): event is Extract<ClassicEvent, { readonly type: "MATCH_ENDED" }> => event.type === "MATCH_ENDED");
    if (ended !== undefined) {
      this.deps.host.ended(live.roomId, matchId, ended.standings);
    }
  }

  /**
   * `CLASSIC_EVENT` with what happened, or `CLASSIC_STATE` when only the table's look changed (an (A) mark).
   * A strike of Lightning is told by the table beside the play (`revealed`), never as an event.
   */
  private tell(live: LiveTable, happened: readonly ClassicEvent[]): void {
    const events = happened.filter((event) => event.type !== "TILE_REVEALED");
    const { roomId, table } = live;
    const serverNow = this.deps.clock();
    this.deps.host.tell(roomId, (seat) => {
      const body = { roomId, serverNow, you: seat, table: tableView(table, seat) };
      const message: classic.ClassicServerMessage = events.length > 0 ? { type: "CLASSIC_EVENT", ...body, events } : { type: "CLASSIC_STATE", ...body };
      return JSON.stringify(message);
    });
  }
}
