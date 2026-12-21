import { CLASSIC_CONFIG, legalPlays, replayClassic, type ClassicEvent, type PlayingPhase, type Seat } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { openTable, tableStep, wakeAt, type Control, type Table, type TableInput, type TableStep, type TableTimes } from "../../src/classic/classicTable.js";
import { tableView } from "../../src/classic/classicTableView.js";

/**
 * One match at its table (design 02, "ClassicTable"; 05 J15, J18; 07 K7, K12),
 * as the pure function the room's queue runs: a table, an input and the time
 * in, the next table and what happened out. No timer, no socket: when the
 * table next wakes is a value (`wakeAt`), and the test is the clock.
 */

const TIMES: TableTimes = {
  turnMs: CLASSIC_CONFIG.turnMs,
  passPauseMs: CLASSIC_CONFIG.passPauseMs,
  roundPauseMs: CLASSIC_CONFIG.roundPauseMs,
  botMs: 800
};
const T0 = 1_000_000;
const MARK = CLASSIC_CONFIG.idleMarkAfterTimeouts;

const HUMANS: readonly [Control, Control, Control, Control] = ["player", "player", "player", "player"];

function open(controls = HUMANS, seed = "table-1", target = 100, times = TIMES): TableStep {
  return openTable({ matchId: "room:m1", setup: { seed, target }, controls }, T0, times);
}

const step = (table: Table, input: TableInput, now: number, times = TIMES): TableStep => tableStep(table, input, now, times);

function playing(table: Table): PlayingPhase {
  if (table.game.phase.kind !== "playing") throw new Error(`no round in play: ${table.game.phase.kind}`);
  return table.game.phase;
}

const turnOf = (table: Table): Seat => playing(table).turn;
const passes = (events: readonly ClassicEvent[]): number => events.filter((event) => event.type === "PASSED").length;

/** A legal move of the seat to move, as a client sends it. */
function legalMove(table: Table): TableInput {
  const phase = playing(table);
  const [first] = legalPlays(phase.hands[phase.turn], phase.line);
  return { type: "PLAY", seat: phase.turn, turnId: table.game.turnId, tile: first!.tile, end: first!.end };
}

/** Wakes the table each time it asks, until `done` or the match is over. */
function runWhile(start: TableStep, now: number, more: (table: Table) => boolean, times = TIMES): { table: Table; now: number; events: ClassicEvent[] } {
  let table = start.table;
  const events: ClassicEvent[] = [...start.events];
  let at = now;
  for (let guard = 0; more(table); guard += 1) {
    const due = wakeAt(table);
    if (due === null || guard > 10_000) throw new Error("the table stopped");
    at = Math.max(at, due);
    const next = step(table, { type: "WAKE" }, at, times);
    table = next.table;
    events.push(...next.events);
  }
  return { table, now: at, events };
}

describe("a table opens (R3) and its first turn's clock (J18)", () => {
  it("lays the 6-6 itself; the clock of the next seat opens once its passes are shown and runs 20 s", () => {
    const opened = open();
    expect(opened.events[0]).toEqual({ type: "ROUND_STARTED", round: 1, lead: expect.any(Number) });
    expect(opened.events[1]).toMatchObject({ type: "PLAYED", tile: { side1: 6, side2: 6 }, source: "opening" });
    const opensAt = T0 + passes(opened.events) * TIMES.passPauseMs;
    expect(tableView(opened.table, null).turnClock).toEqual({ opensAt, endsAt: opensAt + TIMES.turnMs });
    expect(wakeAt(opened.table)).toBe(opensAt + TIMES.turnMs);
    expect(opened.table.moves).toEqual([]);
  });

  it("finds seeds whose opening passes a seat, and waits a pass pause for each", () => {
    const seeds = Array.from({ length: 40 }, (_, at) => `pass-${at}`);
    const passing = seeds.map((seed) => open(HUMANS, seed)).find((opened) => passes(opened.events) > 0);
    expect(passing, "no seed of forty passes after the 6-6").toBeDefined();
    const shown = T0 + passes(passing!.events) * TIMES.passPauseMs;
    expect(tableView(passing!.table, null).turnClock!.opensAt).toBe(shown);
  });
});

describe("the turn clock runs out (R13, K7)", () => {
  it("does nothing before the clock ends, then moves for the seat with the normal bot and counts the timeout", () => {
    const opened = open();
    const seat = turnOf(opened.table);
    const ends = wakeAt(opened.table)!;

    const early = step(opened.table, { type: "WAKE" }, ends - 1);
    expect(early.table).toBe(opened.table);
    expect(early.events).toEqual([]);

    const late = step(opened.table, { type: "WAKE" }, ends);
    expect(late.events[0]).toMatchObject({ type: "PLAYED", seat, source: "timeout" });
    expect(late.table.moves).toEqual([{ type: "TIMEOUT", seat, turnId: opened.table.game.turnId }]);
    expect(late.table.seats[seat].timeouts).toBe(1);
    expect(tableView(late.table, null).autopilot[seat]).toBe(false);
  });

  it(`after ${MARK} timeouts in a row the seat is marked (A) and played at the bots' tempo, until its person acts`, () => {
    let state = open();
    const seat = turnOf(state.table);
    let now = T0;
    // Everyone lets the clock run; the first seat to move counts its timeouts.
    const result = runWhile(state, now, (table) => table.seats[seat].timeouts < MARK);
    state = { table: result.table, events: [] };
    now = result.now;
    expect(tableView(state.table, null).autopilot[seat]).toBe(true);
    expect(result.events.filter((event) => event.type === "PLAYED" && event.seat === seat && event.source === "timeout")).toHaveLength(MARK);

    // Its next turn opens: the server moves for it after the bots' pause, not after 20 s.
    const reached = runWhile(state, now, (table) => table.game.phase.kind !== "playing" || turnOf(table) !== seat);
    const turn = reached.table.pace;
    expect(turn.kind).toBe("turn");
    if (turn.kind !== "turn") return;
    expect(wakeAt(reached.table)).toBe(turn.botAt);
    expect(turn.botAt).toBe(turn.opensAt + TIMES.botMs);

    // The person acts (a line in the chat): the mark goes and their own clock is back.
    const back = step(reached.table, { type: "ACTIVE", seat }, reached.now);
    expect(tableView(back.table, null).autopilot[seat]).toBe(false);
    expect(back.table.seats[seat].timeouts).toBe(0);
    expect(wakeAt(back.table)).toBe(turn.endsAt);
    // Acting again changes nothing.
    expect(step(back.table, { type: "ACTIVE", seat }, reached.now).table).toBe(back.table);
  });

  it("a move of the person's own clears the count, so only timeouts in a row mark them", () => {
    const opened = open();
    const seat = turnOf(opened.table);
    const once = step(opened.table, { type: "WAKE" }, wakeAt(opened.table)!);
    expect(once.table.seats[seat].timeouts).toBe(1);
    const reached = runWhile(once, T0, (table) => table.game.phase.kind !== "playing" || turnOf(table) !== seat);
    const moved = step(reached.table, legalMove(reached.table), reached.now);
    expect(moved.events[0]).toMatchObject({ type: "PLAYED", seat, source: "player" });
    expect(moved.table.seats[seat].timeouts).toBe(0);
  });

  it("one who went away and came back starts the count afresh: the timeouts before do not add to the ones after", () => {
    const opened = open();
    const seat = turnOf(opened.table);
    const counted = runWhile(opened, T0, (table) => table.seats[seat].timeouts < MARK - 1);
    const away = step(counted.table, { type: "CONTROL", seat, control: "away" }, counted.now);
    const back = step(away.table, { type: "CONTROL", seat, control: "player" }, counted.now);
    expect(back.table.seats[seat]).toEqual({ control: "player", timeouts: 0 });
    // MARK - 1 more of their own clocks run out: still not marked.
    const again = runWhile(back, counted.now, (table) => table.seats[seat].timeouts < MARK - 1);
    expect(tableView(again.table, null).autopilot[seat]).toBe(false);
  });
});

describe("bots, leavers' bots and the autopilot (J3, J9, J15)", () => {
  it("a bot moves at the bots' tempo after the move before it", () => {
    const opened = open(["bot", "bot", "bot", "bot"]);
    const due = wakeAt(opened.table)!;
    expect(due).toBe(T0 + passes(opened.events) * TIMES.passPauseMs + TIMES.botMs);
    const moved = step(opened.table, { type: "WAKE" }, due);
    expect(moved.events[0]).toMatchObject({ type: "PLAYED", seat: turnOf(opened.table), source: "timeout" });
    expect(moved.table.seats[turnOf(opened.table)].timeouts).toBe(0);
    expect(tableView(moved.table, null).autopilot).toEqual([false, false, false, false]);
  });

  it("a person who goes away mid-turn is played by the autopilot a bot's pause later; back, their clock is theirs again", () => {
    const opened = open();
    const seat = turnOf(opened.table);
    const opensAt = tableView(opened.table, null).turnClock!.opensAt;
    const later = opensAt + 5_000;

    const away = step(opened.table, { type: "CONTROL", seat, control: "away" }, later);
    expect(away.events).toEqual([]);
    expect(tableView(away.table, null).autopilot[seat]).toBe(true);
    expect(wakeAt(away.table)).toBe(later + TIMES.botMs);
    expect(step(away.table, { type: "CONTROL", seat, control: "away" }, later).table).toBe(away.table);

    const back = step(away.table, { type: "CONTROL", seat, control: "player" }, later + 100);
    expect(tableView(back.table, null).autopilot[seat]).toBe(false);
    expect(wakeAt(back.table)).toBe(opensAt + TIMES.turnMs);
  });

  it("going away before the turn has opened waits for it to open; another seat's going away leaves this turn alone", () => {
    const seeds = Array.from({ length: 40 }, (_, at) => `pass-${at}`);
    const opened = seeds.map((seed) => open(HUMANS, seed)).find((one) => passes(one.events) > 0)!;
    const seat = turnOf(opened.table);
    const opensAt = tableView(opened.table, null).turnClock!.opensAt;
    expect(wakeAt(step(opened.table, { type: "CONTROL", seat, control: "away" }, T0).table)).toBe(opensAt + TIMES.botMs);

    const other = ((seat + 1) % 4) as Seat;
    const elsewhere = step(opened.table, { type: "CONTROL", seat: other, control: "bot" }, T0);
    expect(elsewhere.table.pace).toBe(opened.table.pace);
    expect(wakeAt(elsewhere.table)).toBe(opensAt + TIMES.turnMs);
  });

  it("a leaver's seat is a bot from then on: it is moved at the bots' tempo and shows no (A)", () => {
    const opened = open();
    const seat = turnOf(opened.table);
    const left = step(opened.table, { type: "CONTROL", seat, control: "bot" }, T0);
    expect(tableView(left.table, null).autopilot[seat]).toBe(false);
    expect(wakeAt(left.table)).toBe(tableView(opened.table, null).turnClock!.opensAt + TIMES.botMs);
  });

  it("the clock still wins if the bots' pause were longer than a turn", () => {
    const slow = { ...TIMES, botMs: TIMES.turnMs + 1 };
    const opened = open(["bot", "bot", "bot", "bot"], "table-1", 100, slow);
    const clock = tableView(opened.table, null).turnClock!;
    expect(wakeAt(opened.table)).toBe(clock.endsAt);
  });
});

describe("a move from a person (K12: a turn is applied once)", () => {
  it("is applied on the turn the client saw, and a copy of it is refused as stale", () => {
    const opened = open();
    const move = legalMove(opened.table);
    const played = step(opened.table, move, T0 + 10);
    expect(played.refusal).toBeUndefined();
    expect(played.table.moves).toEqual([{ type: "PLAY", seat: move.type === "PLAY" ? move.seat : 0, turnId: opened.table.game.turnId, tile: expect.anything(), end: expect.any(String) }]);

    const copy = step(played.table, move, T0 + 20);
    expect(copy.refusal).toBe("stale_turn");
    expect(copy.table).toBe(played.table);
    expect(copy.events).toEqual([]);
  });

  it("refuses a seat whose turn it is not, an old turn id, a tile not held and a tile that fits no end", () => {
    const opened = open();
    const table = opened.table;
    const move = legalMove(table);
    if (move.type !== "PLAY") throw new Error("a move");
    const other = ((move.seat + 1) % 4) as Seat;
    expect(step(table, { ...move, seat: other }, T0).refusal).toBe("not_your_turn");
    expect(step(table, { ...move, turnId: move.turnId - 1 }, T0).refusal).toBe("stale_turn");
    // An old turn is stale whoever sends it: the clock beat them, or it is a copy.
    expect(step(table, { ...move, seat: other, turnId: move.turnId - 1 }, T0).refusal).toBe("stale_turn");
    expect(step(table, { ...move, turnId: move.turnId + 1 }, T0).refusal).toBe("stale_turn");
    const notHeld = playing(table).hands[other][0]!;
    expect(step(table, { ...move, tile: notHeld }, T0).refusal).toBe("illegal_play");
    const phase = playing(table);
    const unfit = phase.hands[move.seat].find((tile) => !legalPlays([tile], phase.line).length);
    if (unfit !== undefined) expect(step(table, { ...move, tile: unfit }, T0).refusal).toBe("illegal_play");
    for (const refused of [other, move.seat]) expect(step(table, { ...move, seat: refused, turnId: 0 }, T0).table).toBe(table);
  });

  it("a person's refused move still counts as acting: their (A) mark goes", () => {
    const opened = open();
    const seat = turnOf(opened.table);
    const idle = runWhile(opened, T0, (table) => table.seats[seat].timeouts < MARK);
    expect(tableView(idle.table, null).autopilot[seat]).toBe(true);
    const stale = step(idle.table, { type: "PLAY", seat, turnId: 0, tile: { side1: 0, side2: 0 }, end: "left" }, idle.now);
    expect(stale.refusal).toBeDefined();
    expect(tableView(stale.table, null).autopilot[seat]).toBe(false);
  });
});

describe("between rounds and at the end (R8, R11, NEXT_ROUND)", () => {
  it("shows a finished round for the round pause after its passes, then deals the next", () => {
    const opened = open(["bot", "bot", "bot", "bot"]);
    const over = runWhile(opened, T0, (table) => table.game.phase.kind === "playing");
    expect(over.table.game.phase.kind).toBe("roundOver");
    const lastMove = over.events.map((event) => event.type).lastIndexOf("PLAYED");
    const shown = over.now + passes(over.events.slice(lastMove + 1)) * TIMES.passPauseMs;
    expect(tableView(over.table, null).nextRoundAt).toBe(shown + TIMES.roundPauseMs);
    expect(tableView(over.table, null).turnClock).toBeUndefined();

    expect(step(over.table, { type: "WAKE" }, shown + TIMES.roundPauseMs - 1).table).toBe(over.table);
    const dealt = step(over.table, { type: "WAKE" }, shown + TIMES.roundPauseMs);
    expect(dealt.events[0]).toEqual({ type: "ROUND_STARTED", round: 2, lead: expect.any(Number) });
    expect(dealt.table.moves.at(-1)).toEqual({ type: "NEXT_ROUND" });
    expect(step(over.table, legalMoveOrAny(over.table), shown).refusal).toBe("not_your_turn");
  });

  it("plays a whole match of bots to its target: it ends, sleeps for good, and its moves replay it exactly", () => {
    const opened = open(["bot", "bot", "bot", "bot"], "whole", 50);
    const done = runWhile(opened, T0, (table) => table.game.phase.kind !== "matchOver");
    const ended = done.events.at(-1);
    expect(ended).toMatchObject({ type: "MATCH_ENDED" });
    expect(wakeAt(done.table)).toBeNull();
    expect(step(done.table, { type: "WAKE" }, done.now + 1_000_000).table).toBe(done.table);
    expect(tableView(done.table, null)).not.toHaveProperty("turnClock");
    expect(tableView(done.table, null)).not.toHaveProperty("nextRoundAt");

    const replayed = replayClassic(done.table.setup, done.table.moves);
    expect(replayed.ok && replayed.state).toEqual(done.table.game);
    expect(replayed.ok && replayed.events).toEqual(done.events);
  });
});

describe("what each viewer is shown (J23)", () => {
  it("a seat sees its own hand and the others' counts; a spectator sees no hand at all", () => {
    const opened = open();
    const phase = playing(opened.table);
    const seat = tableView(opened.table, 2);
    expect(seat.phase).toMatchObject({ kind: "playing", hand: phase.hands[2], handCounts: phase.hands.map((hand) => hand.length) });
    const spectator = tableView(opened.table, null);
    expect(spectator.phase.kind).toBe("playing");
    expect(spectator.phase).not.toHaveProperty("hand");
    expect(spectator).toMatchObject({ matchId: "room:m1", target: 100, round: 1, turnId: opened.table.game.turnId, totals: [0, 0, 0, 0], gains: [] });
  });
});

/** Any move, for a table between rounds: there is no legal one. */
function legalMoveOrAny(table: Table): TableInput {
  return { type: "PLAY", seat: 0, turnId: table.game.turnId, tile: { side1: 0, side2: 0 }, end: "left" };
}
