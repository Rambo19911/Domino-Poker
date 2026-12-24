import { applyCommand, fives, playerSnapshot, startMatch, type MatchState, type Rules, type Seat } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { CLASSIC_CAPABILITY, FIVES_CAPABILITY, classicClientMessageSchema, classicServerMessageSchema } from "../../src/classic/protocol.js";
import { releasedServerMessageSchema } from "./releasedProtocol.js";

/**
 * All Fives on Classic's wire. A page from before it goes on reading every message about a Classic room;
 * a page that knows it tells the two tables apart and loses nothing of either.
 */

const AUTOPILOT = [false, true, false, false] as const;
const PERSON = { name: "Ann", avatar: "avatar-03", publicKey: "0123456789abcdef0123456789abcdef" };
const SEATS = [{ kind: "human", ...PERSON, pending: false, away: false }, { kind: "bot" }, { kind: "leaverBot" }, { kind: "free" }];
const at = { roomId: "room", serverNow: 5 };

/** Every message about the table of a match, from its deal to its end, to each seat in turn and to one who only watches. */
function matchMessages(rules: Rules, seed: string) {
  let step = startMatch({ rules, seed, target: 100, lightning: { seed: `${seed}:lightning`, seats: [0, 1, 2, 3] } });
  const messages: { type: string; you: Seat | null; table: ReturnType<typeof tableOf>; events?: readonly unknown[] }[] = [];
  while (step.ok) {
    const { state, events } = step;
    const you = ([0, 1, 2, 3, null] as const)[messages.length % 5]!;
    const table = tableOf(state, you);
    messages.push(
      { type: "CLASSIC_STATE", ...at, you, table },
      { type: "CLASSIC_EVENT", ...at, you, table, events: events.filter((event) => event.type !== "TILE_REVEALED") }
    );
    if (state.phase.kind === "matchOver") return messages;
    step = { ok: true, ...applyCommand(state, nextCommand(state)) };
  }
  throw new Error("the match did not start");
}

function nextCommand(state: MatchState) {
  const { phase, turnId } = state;
  if (phase.kind !== "playing") return { type: "NEXT_ROUND" };
  if (!("laid" in phase)) return { type: "TIMEOUT", seat: phase.turn, turnId };
  // A side arm as soon as there is one, so that all four come up.
  const plays = fives.legalPlays(phase.hands[phase.turn], phase.laid);
  return { type: "PLAY", seat: phase.turn, turnId, ...(plays.find((play) => play.end === "up" || play.end === "down") ?? plays[0]!) };
}

function tableOf(state: MatchState, you: Seat | null) {
  const { seat: _seat, ...view } = playerSnapshot(state, you ?? 0);
  if (you === null && view.phase.kind === "playing") {
    const { hand: _hand, chargedTile: _charged, ...open } = view.phase;
    return { ...view, phase: open, matchId: "room:m1", autopilot: AUTOPILOT, nextRoundAt: 99 };
  }
  return { ...view, matchId: "room:m1", autopilot: AUTOPILOT, turnClock: { opensAt: 10, endsAt: 20_010 } };
}

const room = (more: object = {}) => ({ id: "room", state: "WAITING", target: 100, entryFee: 0, ownerSeat: 0, seats: SEATS, expiresAt: 9, ...more });
const summary = (more: object = {}) => ({ id: "room", owner: PERSON, target: 100, entryFee: 0, state: "WAITING", seats: SEATS, ...more });
const roomMessage = (more: object = {}) => ({ type: "CLASSIC_ROOM", serverNow: 5, you: 0, room: room(more) });
const listMessage = (more: object = {}, rooms: readonly object[] = [summary()]) => ({ type: "CLASSIC_ROOMS", serverNow: 5, rooms, ...more });

const reads = (message: unknown): boolean => classicServerMessageSchema.safeParse(message).success;
const oldPageReads = (message: unknown): boolean => releasedServerMessageSchema.safeParse(message).success;

/** The message without the words that came with All Fives. */
const withoutNewWords = (message: unknown): unknown => JSON.parse(JSON.stringify(message, (key, value: unknown) => (key === "rules" || key === "games" ? undefined : value)));

describe("All Fives on the wire: a page from the release before", () => {
  const messages: readonly unknown[] = [
    listMessage({ games: ["classic", "fives"] }, [summary({ rules: "classic" }), summary({ state: "PLAYING" })]),
    roomMessage({ rules: "classic" }),
    roomMessage({ rules: "classic", state: "RESULT", entryFee: 50, payout: { shares: [140, 0, 60, 0], burned: 0 } }),
    { type: "CLASSIC_ROOM_CLOSED", roomId: "room", reason: "owner_left", gameOver: true },
    { type: "CLASSIC_ERROR", code: "illegal_play", roomId: "room" },
    ...matchMessages("classic", "wire"),
    { type: "CLASSIC_CHAT", roomId: "room", messages: [{ id: "c1", at: 3, text: "gl hf", author: { name: "Ann", seat: 0, publicKey: PERSON.publicKey } }] },
    { type: "CLASSIC_REACTION", roomId: "room", seat: 1, reactionId: "🙂" },
    { type: "CLASSIC_GIFT", roomId: "room", fromSeat: 0, toSeat: 1, giftId: "gift.rose" }
  ];

  it("reads every message about a Classic room as it always did, and a new page reads the new words too", () => {
    expect(messages.map((message) => classicServerMessageSchema.parse(message))).toEqual(messages);
    expect(messages.map((message) => releasedServerMessageSchema.parse(message))).toEqual(messages.map(withoutNewWords));
    expect(new Set(messages.map((message) => (message as { type: string }).type)).size).toBe(9);
  });

  it("would read no table of All Fives, so none can be drawn as Classic's", () => {
    for (const message of matchMessages("fives", "wire")) expect(oldPageReads(message)).toBe(false);
  });
});

describe("All Fives on the wire: a new page", () => {
  it("is named by a capability of its own, beside Classic's", () => {
    expect(FIVES_CAPABILITY).toBe("fives1");
    expect(FIVES_CAPABILITY).not.toBe(CLASSIC_CAPABILITY);
  });

  it("reads a server from before: no rules and no games", () => {
    for (const message of [listMessage(), roomMessage()]) {
      const parsed = classicServerMessageSchema.parse(message);
      expect(parsed).toEqual(message);
      expect(JSON.stringify(parsed)).not.toMatch(/rules|games/);
    }
  });

  it("is told which game a room plays, in the room and in the list", () => {
    for (const message of [roomMessage({ rules: "fives" }), listMessage({}, [summary({ rules: "fives" })])]) expect(classicServerMessageSchema.parse(message)).toEqual(message);
    expect(reads(roomMessage({ rules: "sixes" }))).toBe(false);
    expect(reads(listMessage({}, [summary({ rules: "sixes" })]))).toBe(false);
  });

  it("still gets its list from a server that offers a game it does not know", () => {
    expect(classicServerMessageSchema.parse(listMessage({ games: ["classic", "fives", "sixes"] }))).toEqual(listMessage());
  });

  it("asks for a room of either game, and one without rules is Classic's", () => {
    const create = { type: "CLASSIC_CREATE", target: 150, entryFee: 0 };
    for (const message of [create, { ...create, rules: "classic" }, { ...create, rules: "fives" }]) expect(classicClientMessageSchema.parse(message)).toEqual(message);
    expect(classicClientMessageSchema.safeParse({ ...create, rules: "sixes" }).success).toBe(false);
  });

  it("plays to any of the four arms", () => {
    for (const end of ["left", "right", "up", "down"]) {
      const message = { type: "CLASSIC_PLAY", roomId: "room", turnId: 3, tile: { side1: 5, side2: 5 }, end };
      expect(classicClientMessageSchema.parse(message)).toEqual(message);
    }
  });
});

describe("All Fives on the wire: the match at the table", () => {
  // Its rounds end in each of the four ways.
  const messages = matchMessages("fives", "s965");

  it("keeps everything the game said, for a seat and for one who watches, in every round to the end", () => {
    expect(messages.map((message) => classicServerMessageSchema.parse(message))).toEqual(messages);
    const told = JSON.stringify(messages);
    for (const word of ["out", "blocked", "blockedTie", "target"]) expect(told, word).toContain(`"result":{"kind":"${word}"`);
    for (const arm of ["left", "right", "up", "down"]) expect(told, arm).toContain(`"arm":"${arm}"`);
  });

  const [first] = messages;
  const withTable = (more: object) => ({ ...first, table: { ...first!.table, ...more } });
  const withLaid = (laid: readonly object[]) => withTable({ phase: { ...first!.table.phase, laid } });
  const tile = (arm: string | null) => ({ arm, near: 5, far: 5, seat: 0 });

  it("is told from Classic's by its rules, and never read as Classic's without them", () => {
    expect(reads(withTable({}))).toBe(true);
    for (const rules of [undefined, "classic", "sixes"]) expect(reads(withTable({ rules })), String(rules)).toBe(false);
    const [classic] = matchMessages("classic", "wire");
    expect(reads({ ...classic, table: { ...classic!.table, rules: "fives" } })).toBe(false);
  });

  it("starts from one tile that lies on no arm; every other lies on one", () => {
    expect(reads(withLaid([tile(null), tile("left"), tile("up")]))).toBe(true);
    expect(reads(withLaid([tile("left")]))).toBe(false);
    expect(reads(withLaid([tile(null), tile(null)]))).toBe(false);
    expect(reads(withLaid([tile(null), tile("middle")]))).toBe(false);
  });

  it("keeps the events of each game at its own table", () => {
    const played = { type: "PLAYED", seat: 0, tile: { side1: 5, side2: 5 }, source: "player" };
    const event = (table: object, one: object) => ({ type: "CLASSIC_EVENT", ...at, you: 0, table, events: [one] });
    const [classic] = matchMessages("classic", "wire");
    const scored = { ...played, end: "up", sum: 10, points: 10 };
    expect(classicServerMessageSchema.parse(event(first!.table, scored))).toEqual(event(first!.table, scored));
    expect(reads(event(first!.table, { ...played, end: "left" }))).toBe(false);
    expect(reads(event(classic!.table, scored))).toBe(false);
  });
});
