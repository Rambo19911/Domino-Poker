import {
  applyClassicCommand,
  CLASSIC_CONFIG,
  startClassicMatch,
  type ClassicCommand,
  type ClassicErrorCode,
  type ClassicEvent,
  type ClassicSetup,
  type ClassicState,
  type End,
  type Seat,
  type Tile
} from "@domino-poker/core/classic";
import { pauseAfterStrike } from "@domino-poker/shared";

import type { Seats } from "./room.js";
import { mapSeats, withSeat } from "./roomParts.js";

/**
 * One match at its table (design 02, "ClassicTable"): a pure function from a
 * table, an input and the time to the next table and what happened. The rules
 * are the core's (`applyClassicCommand`); what is added here is time and who
 * moves each seat:
 *
 *   - a person's turn runs a clock of `turnMs` (J18); when it runs out the
 *     server moves for them with the `normal` bot (R13: `TIMEOUT`);
 *   - a bot (J3), a leaver's bot (J9), a person away (J15) and a person who let
 *     the clock run out `idleMarkAfterTimeouts` times in a row (K7) are moved
 *     the same way, a bot's pause after the move before, until the person acts;
 *   - a tile that Lightning turned up is shown before the server moves a seat;
 *   - a turn's clock opens once the passes before it are shown (`passPauseMs`
 *     each); a finished round is shown for `roundPauseMs`, then dealt anew.
 *
 * Every command the table applies is kept in `moves`, so `replayClassic(setup,
 * moves)` is the match. The engine refuses a copy of a move or one the clock
 * beat by its `turnId` (K12), so nothing is applied twice. The table has no
 * timer: when it next wakes is `wakeAt`, and a wake before then changes nothing.
 */

/** Who moves a seat: its person, the server for its person who is away (J15), or the server for a bot (J3, J9). */
export type Control = "player" | "away" | "bot";

export interface TableSeat {
  readonly control: Control;
  /** K7: the person's clocks that ran out in a row. At `idleMarkAfterTimeouts` the server plays for them until they act. */
  readonly timeouts: number;
}

/** What the table waits for, as the game's phase has it. */
export type TablePace =
  /** A round in play: the turn's clock opens at `opensAt` and runs out at `endsAt`; a seat the server moves is moved at `botAt`. */
  | { readonly kind: "turn"; readonly opensAt: number; readonly endsAt: number; readonly botAt: number }
  /** A round is over and shown; the next is dealt at `nextRoundAt`. */
  | { readonly kind: "break"; readonly nextRoundAt: number }
  | { readonly kind: "over" };

export interface Table {
  readonly matchId: string;
  readonly setup: ClassicSetup;
  readonly game: ClassicState;
  readonly seats: Seats<TableSeat>;
  /** Every command applied, in order. */
  readonly moves: readonly ClassicCommand[];
  readonly pace: TablePace;
  /** When Lightning last turned a tile up; missing before it has. */
  readonly struckAt?: number | undefined;
}

export interface TableTimes {
  readonly turnMs: number;
  readonly passPauseMs: number;
  readonly roundPauseMs: number;
  /** The pause before a move the server makes: the server's bot tempo. */
  readonly botMs: number;
}

export interface TableStart {
  readonly matchId: string;
  readonly setup: ClassicSetup;
  readonly controls: Seats<Control>;
}

export type TableInput =
  /** A person's move on the turn their client saw. */
  | { readonly type: "PLAY"; readonly seat: Seat; readonly turnId: number; readonly tile: Tile; readonly end: End }
  /** The table's timer: whatever is due is done. */
  | { readonly type: "WAKE" }
  /** The room handed the seat to the autopilot or a bot, or back to its person. */
  | { readonly type: "CONTROL"; readonly seat: Seat; readonly control: Control }
  /** The seat's person did something at the table (K7). */
  | { readonly type: "ACTIVE"; readonly seat: Seat };

export type TableRefusal = "not_your_turn" | "stale_turn" | "illegal_play";

/** The next table and the engine's events. A refused move changes no more than the mover's (A) mark. */
export interface TableStep {
  readonly table: Table;
  readonly events: readonly ClassicEvent[];
  readonly refusal?: TableRefusal;
}

/** The engine's reasons as a client is told them. */
const REFUSALS: Readonly<Record<ClassicErrorCode, TableRefusal>> = {
  not_your_turn: "not_your_turn",
  wrong_phase: "not_your_turn",
  stale_turn: "stale_turn",
  tile_not_in_hand: "illegal_play",
  illegal_play: "illegal_play",
  no_legal_play: "illegal_play",
  invalid_command: "illegal_play",
  invalid_setup: "illegal_play"
};

export function openTable(start: TableStart, now: number, times: TableTimes): TableStep {
  const opened = startClassicMatch(start.setup);
  if (!opened.ok) {
    throw new Error(`[classic] table ${start.matchId} cannot start: ${opened.errors.map((error) => error.code).join(", ")}`);
  }
  const seats = mapSeats(start.controls, (control): TableSeat => ({ control, timeouts: 0 }));
  const table: Table = { matchId: start.matchId, setup: start.setup, game: opened.state, seats, moves: [], pace: paceAfter(opened.state, opened.events, undefined, now, times) };
  return { table, events: opened.events };
}

export function tableStep(table: Table, input: TableInput, now: number, times: TableTimes): TableStep {
  switch (input.type) {
    case "PLAY":
      return play(acted(table, input.seat), input, now, times);
    case "WAKE":
      return wake(table, now, times);
    case "CONTROL":
      return quiet(control(table, input.seat, input.control, now, times));
    case "ACTIVE":
      return quiet(acted(table, input.seat));
  }
}

/** When the table next has something to do; `null` once the match is over. */
export function wakeAt(table: Table): number | null {
  const pace = table.pace;
  switch (pace.kind) {
    case "turn":
      return movedByServer(table.seats[turnOf(table.game)]) ? Math.min(pace.botAt, pace.endsAt) : pace.endsAt;
    case "break":
      return pace.nextRoundAt;
    case "over":
      return null;
  }
}

/** K7: a person whose clock ran out this many times in a row is shown (A) and played for. */
export function isIdle(seat: TableSeat): boolean {
  return seat.control === "player" && seat.timeouts >= CLASSIC_CONFIG.idleMarkAfterTimeouts;
}

/** (A): the server plays this person's seat for them now. A bot's seat is a bot, not an autopilot. */
export function onAutopilot(seat: TableSeat): boolean {
  return seat.control === "away" || isIdle(seat);
}

function movedByServer(seat: TableSeat): boolean {
  return seat.control !== "player" || isIdle(seat);
}

function quiet(table: Table): TableStep {
  return { table, events: [] };
}

function turnOf(game: ClassicState): Seat {
  if (game.phase.kind !== "playing") {
    throw new Error("[classic] a turn of a table with no round in play");
  }
  return game.phase.turn;
}

/** The person acted: their timeouts no longer run in a row. */
function acted(table: Table, at: Seat): Table {
  const seat = table.seats[at];
  return seat.timeouts === 0 ? table : { ...table, seats: withSeat(table.seats, at, { ...seat, timeouts: 0 }) };
}

/** A seat changes hands. If it is the seat to move, the server moves it a bot's pause from now, never before the turn opens. */
function control(table: Table, at: Seat, to: Control, now: number, times: TableTimes): Table {
  if (table.seats[at].control === to) {
    return table;
  }
  const seats = withSeat(table.seats, at, { control: to, timeouts: 0 });
  const pace = table.pace;
  if (pace.kind !== "turn" || turnOf(table.game) !== at) {
    return { ...table, seats };
  }
  return { ...table, seats, pace: { ...pace, botAt: botMovesAt(Math.max(pace.opensAt, now), table.struckAt, times) } };
}

function play(table: Table, input: Extract<TableInput, { readonly type: "PLAY" }>, now: number, times: TableTimes): TableStep {
  const command: ClassicCommand = { type: "PLAY", seat: input.seat, turnId: input.turnId, tile: input.tile, end: input.end };
  const result = applyClassicCommand(table.game, command);
  const [error] = result.errors;
  if (error !== undefined) {
    // A move for a turn that is over is stale, whoever's turn it is now: a copy of a move, or one the clock beat (K12).
    return { table, events: [], refusal: input.turnId === table.game.turnId ? REFUSALS[error.code] : "stale_turn" };
  }
  return { table: applied(table, command, result.state, result.events, now, times), events: result.events };
}

function wake(table: Table, now: number, times: TableTimes): TableStep {
  const due = wakeAt(table);
  if (due === null || now < due) {
    return quiet(table);
  }
  return table.pace.kind === "break" ? command(table, { type: "NEXT_ROUND" }, now, times) : timeout(table, now, times);
}

/** R13: the server moves for the seat. A person's own clock that ran out counts toward K7; a seat already played for does not. */
function timeout(table: Table, now: number, times: TableTimes): TableStep {
  const at = turnOf(table.game);
  const seat = table.seats[at];
  const counted = movedByServer(seat) ? table : { ...table, seats: withSeat(table.seats, at, { ...seat, timeouts: seat.timeouts + 1 }) };
  return command(counted, { type: "TIMEOUT", seat: at, turnId: table.game.turnId }, now, times);
}

/** A command the table makes itself: the engine never refuses one, so a refusal is a bug and is loud. */
function command(table: Table, made: ClassicCommand, now: number, times: TableTimes): TableStep {
  const result = applyClassicCommand(table.game, made);
  const [error] = result.errors;
  if (error !== undefined) {
    throw new Error(`[classic] table ${table.matchId}: its own ${made.type} was refused (${error.code})`);
  }
  return { table: applied(table, made, result.state, result.events, now, times), events: result.events };
}

function applied(table: Table, made: ClassicCommand, game: ClassicState, events: readonly ClassicEvent[], now: number, times: TableTimes): Table {
  const struckAt = events.some((event) => event.type === "TILE_REVEALED") ? now : table.struckAt;
  return { ...table, game, moves: [...table.moves, made], pace: paceAfter(game, events, struckAt, now, times), struckAt };
}

/** The server moves a seat a bot's pause after `from`, and not before a tile turned up at `struckAt` has been shown. */
function botMovesAt(from: number, struckAt: number | undefined, times: TableTimes): number {
  return from + pauseAfterStrike(times.botMs, struckAt === undefined ? undefined : from - struckAt);
}

/** What the table waits for after `events`: each pass is shown for a pass pause before anything else happens. */
function paceAfter(game: ClassicState, events: readonly ClassicEvent[], struckAt: number | undefined, now: number, times: TableTimes): TablePace {
  const shown = now + events.filter((event) => event.type === "PASSED").length * times.passPauseMs;
  switch (game.phase.kind) {
    case "playing":
      return { kind: "turn", opensAt: shown, endsAt: shown + times.turnMs, botAt: botMovesAt(shown, struckAt, times) };
    case "roundOver":
      return { kind: "break", nextRoundAt: shown + times.roundPauseMs };
    case "matchOver":
      return { kind: "over" };
  }
}
