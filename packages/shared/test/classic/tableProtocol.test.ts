import { applyClassicCommand, classicPlayerSnapshot, startClassicMatch, type ClassicEvent, type ClassicState } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { classicErrorCodes, classicServerMessageSchema } from "../../src/classic/protocol.js";

/**
 * The match at the table on the wire (slice 6c): `CLASSIC_STATE` (the table as
 * it is), `CLASSIC_EVENT` (what happened, and the table after it) and
 * `CLASSIC_CHAT` (lines of the room's chat). Built here from a real match of
 * the core, so the schema is checked against what the engine produces.
 */

function started(): { readonly state: ClassicState; readonly events: readonly ClassicEvent[] } {
  const start = startClassicMatch({ seed: "wire", target: 100 });
  if (!start.ok) throw new Error("the match did not start");
  return start;
}

/** A finished round: every seat moved by the clock until the first round is over. */
function roundOver(): { readonly state: ClassicState; readonly events: readonly ClassicEvent[] } {
  let { state } = started();
  const events: ClassicEvent[] = [];
  while (state.phase.kind === "playing") {
    const result = applyClassicCommand(state, { type: "TIMEOUT", seat: state.phase.turn, turnId: state.turnId });
    state = result.state;
    events.push(...result.events);
  }
  return { state, events };
}

const AUTOPILOT = [false, true, false, false] as const;

/** The table as the seat sees it: its own hand, the others' counts. */
function seatView(state: ClassicState, seat: 0 | 1 | 2 | 3) {
  const { target, round, turnId, totals, gains, phase } = classicPlayerSnapshot(state, seat);
  return { matchId: "room:m1", target, round, turnId, totals, gains, phase, autopilot: AUTOPILOT, turnClock: { opensAt: 10, endsAt: 20_010 } };
}

const parse = (message: unknown) => classicServerMessageSchema.parse(message);

describe("the Classic protocol: the match at the table", () => {
  it("adds the table's five messages after the room's", () => {
    const [classicMessages] = classicServerMessageSchema.options;
    const serverTypes = classicMessages.options.map((option) => option.shape.type.value);
    expect(serverTypes).toEqual(["CLASSIC_ROOMS", "CLASSIC_ROOM", "CLASSIC_ROOM_CLOSED", "CLASSIC_ERROR", "CLASSIC_STATE", "CLASSIC_EVENT", "CLASSIC_CHAT", "CLASSIC_REACTION", "CLASSIC_GIFT"]);
  });

  it("a seat is sent the table with its own hand; the schema keeps every field the engine gave", () => {
    const { state } = started();
    const message = { type: "CLASSIC_STATE", roomId: "room", serverNow: 5, you: 1, table: seatView(state, 1) };
    expect(parse(message)).toEqual(message);
  });

  it("a spectator is sent the same table without a hand (J23)", () => {
    const { state } = started();
    const { hand: _hand, ...open } = seatView(state, 1).phase as Extract<ReturnType<typeof seatView>["phase"], { kind: "playing" }>;
    const message = { type: "CLASSIC_STATE", roomId: "room", serverNow: 5, you: null, table: { ...seatView(state, 1), phase: open } };
    const parsed = parse(message);
    expect(parsed).toEqual(message);
    expect(parsed.type === "CLASSIC_STATE" && parsed.table.phase.kind === "playing" && "hand" in parsed.table.phase).toBe(false);
  });

  it("an event message carries what happened, as the engine said it, and the table after it", () => {
    const opening = started();
    const message = { type: "CLASSIC_EVENT", roomId: "room", serverNow: 6, you: 0, events: opening.events, table: seatView(opening.state, 0) };
    expect(parse(message)).toEqual(message);

    const over = roundOver();
    const { turnClock: _clock, ...between } = seatView(over.state, 2);
    const after = { type: "CLASSIC_EVENT", roomId: "room", serverNow: 7, you: 2, events: over.events, table: { ...between, nextRoundAt: 99 } };
    expect(parse(after)).toEqual(after);
    expect(over.events.map((event) => event.type)).toContain("ROUND_ENDED");
  });

  it("the line says where the round's first tile lies, so every client draws the line the same", () => {
    const { state } = started();
    const table = seatView(state, 0);
    const stateOf = (line: unknown) => ({ type: "CLASSIC_STATE", roomId: "r", serverNow: 1, you: 0, table: { ...table, phase: { ...table.phase, line } } });
    const tiles = [
      { left: 2, right: 6 },
      { left: 6, right: 6 },
      { left: 6, right: 3 }
    ];
    const parsed = parse(stateOf({ tiles, first: 1 }));
    expect(parsed.type === "CLASSIC_STATE" && parsed.table.rules !== "fives" && parsed.table.phase.kind === "playing" && parsed.table.phase.line).toEqual({ tiles, first: 1 });

    const refused = (line: unknown): boolean => !classicServerMessageSchema.safeParse(stateOf(line)).success;
    expect(refused({ tiles })).toBe(true);
    expect(refused({ tiles, first: 3 })).toBe(true);
    expect(refused({ tiles, first: -1 })).toBe(true);
    expect(refused({ tiles, first: 0.5 })).toBe(true);
    expect(refused({ tiles, first: 2 })).toBe(false);
    // An empty line has no first tile: its index is 0.
    expect(refused({ tiles: [], first: 0 })).toBe(false);
    expect(refused({ tiles: [], first: 1 })).toBe(true);
  });

  it("the line says who played each tile, and a tile that does not say is taken as before", () => {
    const { state } = started();
    const table = seatView(state, 0);
    const stateOf = (tiles: unknown) => ({ type: "CLASSIC_STATE", roomId: "r", serverNow: 1, you: 0, table: { ...table, phase: { ...table.phase, line: { tiles, first: 0 } } } });
    const linePlayed = (message: unknown) => {
      const parsed = parse(message);
      return parsed.type === "CLASSIC_STATE" && parsed.table.rules !== "fives" && parsed.table.phase.kind === "playing" && parsed.table.phase.line.tiles;
    };
    const mixed = [{ left: 6, right: 6, seat: 3 }, { left: 6, right: 2 }];
    expect(linePlayed(stateOf(mixed))).toEqual(mixed);
    expect(linePlayed(stateOf([{ left: 6, right: 2 }]))).toEqual([{ left: 6, right: 2 }]);
    // Of the real match: the opening tile is the one of the seat that led.
    const { phase } = state;
    expect(phase.kind === "playing" && linePlayed(stateOf(phase.line.tiles))).toEqual([{ left: 6, right: 6, seat: phase.kind === "playing" && phase.lead }]);
    // A field a client does not know, as `seat` is to one that is still open from before, is dropped and the table is drawn.
    expect(linePlayed(stateOf([{ left: 6, right: 6, seat: 3, ofTomorrow: true }]))).toEqual([{ left: 6, right: 6, seat: 3 }]);
  });

  it("each finished round's gain says how the round ended", () => {
    const { state } = roundOver();
    const { turnClock: _clock, ...table } = seatView(state, 0);
    const stateOf = (gains: unknown) => ({ type: "CLASSIC_STATE", roomId: "r", serverNow: 1, you: 0, table: { ...table, gains } });
    const gains = [
      { round: 1, kind: "out", seat: 2, gain: 31 },
      { round: 2, kind: "blocked", seat: 0, gain: 12 },
      { round: 3, kind: "blockedTie", seat: null, gain: 0 }
    ];
    const parsed = parse(stateOf(gains));
    expect(parsed.type === "CLASSIC_STATE" && parsed.table.gains).toEqual(gains);
    expect(state.gains.map((gain) => gain.kind)).toEqual([state.phase.kind === "playing" ? "" : state.phase.result.kind]);

    const refused = (gain: unknown): boolean => !classicServerMessageSchema.safeParse(stateOf([gain])).success;
    expect(refused({ round: 1, seat: 2, gain: 31 })).toBe(true);
    expect(refused({ round: 1, kind: "won", seat: 2, gain: 31 })).toBe(true);
    // A round nobody won names no seat and gives nothing; a round someone won names them.
    expect(refused({ round: 1, kind: "blockedTie", seat: 2, gain: 0 })).toBe(true);
    expect(refused({ round: 1, kind: "blockedTie", seat: null, gain: 5 })).toBe(true);
    expect(refused({ round: 1, kind: "out", seat: null, gain: 0 })).toBe(true);
    expect(refused({ round: 1, kind: "blocked", seat: null, gain: 0 })).toBe(true);
  });

  it("refuses an event the engine never sends", () => {
    const { state } = started();
    const table = seatView(state, 0);
    const played = { type: "PLAYED", seat: 0, tile: { side1: 6, side2: 6 }, end: "left", source: "cheat" };
    expect(classicServerMessageSchema.safeParse({ type: "CLASSIC_EVENT", roomId: "r", serverNow: 1, you: 0, events: [played], table }).success).toBe(false);
  });

  it("a chat line names its author by name and seat, never by account", () => {
    const line = { id: "c1", at: 3, text: "gl hf", author: { name: "Ann", seat: 0 } };
    const spectator = { id: "c2", at: 4, text: "nice", author: { name: "Eve", seat: null } };
    const message = { type: "CLASSIC_CHAT", roomId: "room", messages: [line, spectator] };
    expect(parse(message)).toEqual(message);
    const leaky = parse({ ...message, messages: [{ ...line, author: { ...line.author, userId: "u-1" } }] });
    expect(leaky.type === "CLASSIC_CHAT" && leaky.messages[0]!.author).toEqual(line.author);
  });

  it("refuses a move or a line with a code a client can translate", () => {
    for (const code of ["not_your_turn", "stale_turn", "illegal_play", "guests_cannot_chat", "chat_rate_limited", "chat_busy", "chat_bad_text"]) {
      expect(classicErrorCodes, code).toContain(code);
    }
  });
});

describe("Lightning on the wire", () => {
  /** The first change after which the seat that struck and a tile that is face up are both in a view. */
  function struck(): { readonly state: ClassicState; readonly events: readonly ClassicEvent[] } {
    const start = startClassicMatch({ seed: "wire", target: 100, lightning: { seed: "wire:lightning", seats: [0, 1, 2, 3] } });
    if (!start.ok) throw new Error("the match did not start");
    let step: { readonly state: ClassicState; readonly events: readonly ClassicEvent[] } = start;
    while (step.state.phase.kind === "playing") {
      if (step.events.some((event) => event.type === "TILE_REVEALED")) return step;
      step = applyClassicCommand(step.state, { type: "TIMEOUT", seat: step.state.phase.turn, turnId: step.state.turnId });
    }
    throw new Error("nothing struck in the first round");
  }

  const messagesOf = (state: ClassicState, events: readonly ClassicEvent[]) =>
    ([0, 1, 2, 3] as const).map((you) => ({ type: "CLASSIC_EVENT", roomId: "room", serverNow: 6, you, events, table: seatView(state, you) }));

  it("a seat is sent the tiles that are face up and its own charged tile, and the schema keeps them", () => {
    const { state, events } = struck();
    const messages = messagesOf(state, events.filter((event) => event.type !== "TILE_REVEALED"));

    expect(messages.map(parse)).toEqual(messages);
    expect(JSON.stringify(messages)).toContain('"revealed":[{"seat"');
    expect(JSON.stringify(messages)).toContain('"chargedTile"');
  });

  it("the game's own word of a strike is not on the wire: a page from before Lightning would refuse the whole message", () => {
    const { state, events } = struck();

    expect(messagesOf(state, events).map((message) => classicServerMessageSchema.safeParse(message).success)).toEqual([false, false, false, false]);
  });
});
