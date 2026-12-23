import type { cup } from "@domino-poker/shared";

import { isMine, seatsOf, type MyPlace, type SeatView, type Sitter } from "./tablesView";

/**
 * The whole cup as one grid: every table of every stage, and the threads
 * players follow from a table to the next one. Pure: `CupGrid` draws it.
 *
 * A stage nobody is drawn into yet has its tables all the same, empty: as many
 * as the plan gives the players there are.
 */
export interface GridTable {
  readonly stage: number;
  readonly no: number;
  /** Null until the stage is drawn: the card is empty. */
  readonly table: cup.LiveTable | null;
  readonly seats: readonly SeatView[] | null;
  readonly mine: boolean;
}

export interface GridStage {
  readonly stage: cup.Stage;
  readonly tables: readonly GridTable[];
}

/** Where a thread ends: a table, or the champion's place. */
export type GridEnd = { readonly stage: number; readonly no: number } | "champion";

export interface GridThread {
  /** The same thread keeps its id while the cup goes on, so it grows once. */
  readonly id: string;
  readonly from: { readonly stage: number; readonly no: number };
  readonly to: GridEnd;
  /**
   * `plan`: how the stages follow each other; nobody has gone this way yet.
   * `ready`: the table is done and its players wait for the next draw.
   * `taken`: the players named went this way.
   */
  readonly kind: "plan" | "ready" | "taken";
  readonly players: readonly string[];
}

export interface CupGridView {
  readonly stages: readonly GridStage[];
  readonly threads: readonly GridThread[];
  /** Null while nobody has won. */
  readonly champion: Sitter;
}

export const keyOf = (end: GridEnd): string => (end === "champion" ? end : `${end.stage}/${end.no}`);

/** `drawn`: a stage's tables as the live topics hold them; null while it is not drawn, or not here yet. */
export function cupGrid(stages: readonly cup.Stage[], drawn: (index: number) => cup.StageTopic | null, mine: MyPlace | null): CupGridView {
  const rows = stages.map((stage) => stageRow(stage, drawn(stage.index), mine));
  return {
    stages: rows,
    threads: rows.flatMap((row, index) => threadsFrom(row, rows[index + 1])),
    champion: championOf(rows.at(-1))
  };
}

function stageRow(stage: cup.Stage, topic: cup.StageTopic | null, mine: MyPlace | null): GridStage {
  if (topic === null) {
    const tables = Array.from({ length: stage.tables }, (_, index) => ({ stage: stage.index, no: index + 1, table: null, seats: null, mine: false }));
    return { stage, tables };
  }
  return {
    stage,
    tables: topic.tables.map((table) => ({
      stage: stage.index,
      no: table.no,
      table,
      seats: seatsOf(table, topic.players),
      mine: isMine(stage.index, table, mine)
    }))
  };
}

const isDrawn = (row: GridStage): boolean => row.tables.some((table) => table.table !== null);

/** The threads out of a stage: into the next one, or from the final to the champion. */
function threadsFrom(row: GridStage, next: GridStage | undefined): readonly GridThread[] {
  if (next === undefined) return row.tables.map(championThread);
  return isDrawn(row) && isDrawn(next) ? takenThreads(row, next) : row.tables.map((table, index) => plannedThread(row, next, table, index));
}

function championThread(table: GridTable): GridThread {
  const winner = table.seats === null ? null : winnerOf(table.seats);
  return thread(table, "champion", winner === null ? "plan" : "taken", winner === null || winner === "gone" ? [] : [winner.u]);
}

/** The tables of a stage fall evenly on those of the next: who goes where is drawn only when the stage begins. */
function plannedThread(row: GridStage, next: GridStage, table: GridTable, index: number): GridThread {
  const to = Math.floor((index * next.tables.length) / row.tables.length) + 1;
  return thread(table, { stage: next.stage.index, no: to }, table.table?.st === "done" ? "ready" : "plan", []);
}

/** One thread for each pair of tables people went between. */
function takenThreads(row: GridStage, next: GridStage): readonly GridThread[] {
  const came = new Map<string, GridTable>();
  for (const table of row.tables) {
    for (const player of peopleAt(table)) came.set(player, table);
  }
  const threads = new Map<string, GridThread>();
  for (const table of next.tables) {
    for (const player of peopleAt(table)) {
      const from = came.get(player);
      if (from === undefined) continue;
      const one = thread(from, table, "taken", [player]);
      const known = threads.get(one.id);
      threads.set(one.id, known === undefined ? one : { ...known, players: [...known.players, player] });
    }
  }
  return [...threads.values()];
}

function thread(from: GridTable, to: GridTable | GridEnd, kind: GridThread["kind"], players: readonly string[]): GridThread {
  const end: GridEnd = to === "champion" ? to : { stage: to.stage, no: to.no };
  const start = { stage: from.stage, no: from.no };
  // A planned way and a taken one between the same tables are two threads: the second grows over the first.
  return { id: `${kind === "taken" ? "taken" : "plan"}:${keyOf(start)}>${keyOf(end)}`, from: start, to: end, kind, players };
}

export function peopleAt(table: GridTable): readonly string[] {
  return (table.seats ?? []).flatMap((seat) => (seat.player === null || seat.player === "gone" ? [] : [seat.player.u]));
}

const winnerOf = (seats: readonly SeatView[]): Sitter => seats.find((seat) => seat.place === 1)?.player ?? null;

function championOf(final: GridStage | undefined): Sitter {
  const seats = final?.stage.rule === "final" ? final.tables[0]?.seats : null;
  return seats == null ? null : winnerOf(seats);
}

/** The way of the players named: the tables they sat at and the threads between them. */
export function wayOf(view: CupGridView, players: ReadonlySet<string>): ReadonlySet<string> {
  const keys = new Set<string>();
  if (players.size === 0) return keys;
  for (const row of view.stages) {
    for (const table of row.tables) {
      if (peopleAt(table).some((player) => players.has(player))) keys.add(keyOf(table));
    }
  }
  for (const each of view.threads) {
    if (each.players.some((player) => players.has(player))) {
      keys.add(each.id);
      keys.add(keyOf(each.to));
    }
  }
  return keys;
}

/** The accounts whose name holds the words searched for. */
export function playersNamed(view: CupGridView, query: string): ReadonlySet<string> {
  const wanted = query.trim().toLocaleLowerCase();
  const found = new Set<string>();
  if (wanted === "") return found;
  for (const row of view.stages) {
    for (const table of row.tables) {
      for (const seat of table.seats ?? []) {
        if (seat.player === null || seat.player === "gone") continue;
        if (seat.player.n.toLocaleLowerCase().includes(wanted)) found.add(seat.player.u);
      }
    }
  }
  return found;
}
