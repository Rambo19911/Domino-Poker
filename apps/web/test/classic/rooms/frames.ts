import type { classic, PublicKey, PublicLoadout } from "@domino-poker/shared";

/**
 * Server frames of Classic Domino's rooms, built as the server sends them
 * (`packages/shared/src/classic/protocol.ts`), for the client's tests.
 */

type RoomView = classic.ClassicRoomView;
type Seat = 0 | 1 | 2 | 3;
type TableView = classic.ClassicTableView;
type FivesTableView = classic.FivesTableView;
type FivesResult = Extract<FivesTableView["phase"], { kind: "roundOver" }>["result"];
type Frame = classic.ClassicServerMessage;

export const ROOM = "room-1";
export const OTHER = "room-2";

export const free = { kind: "free" } as const;
export const bot = { kind: "bot" } as const;
/** The bot that played on for someone who left the match (J9). */
export const leaverBot = { kind: "leaverBot" } as const;
export const human = (name: string, more: Partial<{ avatar: string | null; publicKey: PublicKey | null; pending: boolean; away: boolean; loadout: PublicLoadout }> = {}) =>
  ({ kind: "human", name, avatar: null, publicKey: null, pending: false, away: false, ...more }) as const;

export function roomView(more: Partial<RoomView> = {}): RoomView {
  return {
    id: ROOM,
    state: "WAITING",
    target: 100,
    entryFee: 0,
    ownerSeat: 0,
    seats: [human("Anna"), free, free, free],
    expiresAt: 3_600_000,
    ...more
  };
}

export function roomFrame(more: Partial<RoomView> = {}, you: Seat | null = 0, serverNow = 10_000): Frame {
  return { type: "CLASSIC_ROOM", serverNow, room: roomView(more), you };
}

export function summary(more: Partial<classic.ClassicRoomSummary> = {}): classic.ClassicRoomSummary {
  return { id: ROOM, owner: { name: "Anna", avatar: null, publicKey: null }, target: 100, entryFee: 0, state: "WAITING", seats: [human("Anna"), free, free, free], ...more };
}

export function listFrame(rooms: readonly classic.ClassicRoomSummary[], serverNow = 10_000): Frame {
  return { type: "CLASSIC_ROOMS", serverNow, rooms };
}

/** The list of a server that has rooms for All Fives too, and says so. */
export function bothGamesListFrame(rooms: readonly classic.ClassicRoomSummary[]): Frame {
  return { type: "CLASSIC_ROOMS", serverNow: 10_000, rooms, games: ["classic", "fives"] };
}

export function closedFrame(reason: classic.ClassicCloseReason, roomId = ROOM): Frame {
  return { type: "CLASSIC_ROOM_CLOSED", roomId, reason };
}

/** The room's last game is over: nobody closed it. */
export function gameOverFrame(roomId = ROOM): Frame {
  return { type: "CLASSIC_ROOM_CLOSED", roomId, reason: "owner_left", gameOver: true };
}

export function errorFrame(code: Extract<Frame, { type: "CLASSIC_ERROR" }>["code"], roomId?: string): Frame {
  return { type: "CLASSIC_ERROR", code, ...(roomId === undefined ? {} : { roomId }) };
}

const noFlags = [false, false, false, false, false, false, false] as const;

/** A round in play: seat `turn` to move on `line`, the receiver holding `hand`. */
export function playingTable(more: Partial<TableView> = {}, phase: Partial<Extract<TableView["phase"], { kind: "playing" }>> = {}): TableView {
  return {
    matchId: `${ROOM}:m1`,
    target: 100,
    round: 1,
    turnId: 5,
    totals: [0, 0, 0, 0],
    gains: [],
    phase: {
      kind: "playing",
      hand: [
        { side1: 6, side2: 3 },
        { side1: 1, side2: 2 }
      ],
      handCounts: [2, 6, 6, 6],
      line: { tiles: [{ left: 6, right: 6 }], first: 0 },
      turn: 0,
      passesInRow: 0,
      lead: 1,
      passedOn: [noFlags, noFlags, noFlags, noFlags],
      ...phase
    },
    autopilot: [false, false, false, false],
    turnClock: { opensAt: 10_000, endsAt: 30_000 },
    ...more
  };
}

export const outResult = {
  kind: "out",
  winner: 1,
  gain: 19,
  hands: [[{ side1: 1, side2: 2 }], [], [{ side1: 4, side2: 5 }], [{ side1: 0, side2: 1 }, { side1: 3, side2: 3 }]],
  line: { tiles: [{ left: 6, right: 6 }, { left: 6, right: 3 }], first: 0 }
} as const satisfies Extract<TableView["phase"], { kind: "roundOver" }>["result"];

export function roundOverTable(more: Partial<TableView> = {}): TableView {
  const { turnClock: _clock, ...rest } = playingTable();
  return { ...rest, phase: { kind: "roundOver", result: outResult, nextLead: 1 }, totals: [0, 19, 0, 0], gains: [{ round: 1, kind: "out", seat: 1, gain: 19 }], nextRoundAt: 20_000, ...more };
}

export function matchOverTable(more: Partial<TableView> = {}): TableView {
  const { turnClock: _clock, ...rest } = playingTable();
  return {
    ...rest,
    phase: { kind: "matchOver", result: outResult, standings: [1, 0, 3, 2] },
    totals: [40, 119, 10, 30],
    gains: [{ round: 1, kind: "out", seat: 1, gain: 119 }],
    ...more
  };
}

export function stateFrame(table: TableView = playingTable(), you: Seat | null = 0, serverNow = 10_000, roomId = ROOM): Frame {
  return { type: "CLASSIC_STATE", roomId, serverNow, you, table };
}

/**
 * A round of All Fives in play: the spinner 5-5 has a tile on both sides, so all four arms are open,
 * with 1 and 4 at the line's ends. The receiver holds 1-5, which goes to three of them.
 */
export function fivesTable(more: Partial<FivesTableView> = {}, phase: Partial<Extract<FivesTableView["phase"], { kind: "playing" }>> = {}): FivesTableView {
  const { rules: _rules, phase: inPlay, ...rest } = playingTable();
  if (inPlay.kind !== "playing") throw new Error("the round is not in play");
  const { line: _line, ...open } = inPlay;
  return {
    ...rest,
    rules: "fives",
    target: 150,
    scoredAt: [0, 0, 0, 1],
    gains: [],
    totals: [0, 0, 0, 10],
    phase: { ...open, hand: [{ side1: 1, side2: 5 }, { side1: 2, side2: 3 }], laid: fivesLaid, ...phase },
    ...more
  };
}

const fivesLaid = [
  { arm: null, near: 5, far: 5, seat: 3 },
  { arm: "left", near: 5, far: 1, seat: 1 },
  { arm: "right", near: 5, far: 4, seat: 2 }
] as const satisfies FivesResult["laid"];

/** The round is over: seat 1 went out for the pips of the others, 3 + 9 + 7, rounded to 20. */
export const fivesOut = {
  kind: "out",
  winner: 1,
  gain: 20,
  hands: [[{ side1: 1, side2: 2 }], [], [{ side1: 4, side2: 5 }], [{ side1: 0, side2: 1 }, { side1: 3, side2: 3 }]],
  laid: fivesLaid
} as const satisfies FivesResult;

export function fivesRoundOver(result: FivesResult = fivesOut): FivesTableView {
  const { turnClock: _clock, ...rest } = fivesTable();
  return { ...rest, phase: { kind: "roundOver", result, nextLead: 1 }, totals: [0, 20, 0, 10], gains: [{ round: 1, kind: "out", seat: 1, gain: 20, points: [0, 20, 0, 10] }], nextRoundAt: 20_000 };
}

/** Seat 1 reached 150 with a play: the ends 1 + 4 make its last 5 points. */
export function fivesMatchOver(): FivesTableView {
  const { turnClock: _clock, ...rest } = fivesTable();
  const { hands } = fivesOut;
  return {
    ...rest,
    phase: { kind: "matchOver", result: { kind: "target", winner: 1, hands, laid: fivesLaid }, standings: [1, 0, 3, 2] },
    totals: [40, 150, 10, 30],
    gains: [{ round: 1, kind: "target", seat: 1, gain: 0, points: [40, 150, 10, 30] }]
  };
}

export function fivesFrame(table: FivesTableView = fivesTable(), you: Seat | null = 0, serverNow = 10_000): Frame {
  return { type: "CLASSIC_STATE", roomId: ROOM, serverNow, you, table };
}

export function fivesEventFrame(events: readonly classic.FivesTableEvent[], table: FivesTableView = fivesTable(), you: Seat | null = 0, serverNow = 10_000): Frame {
  return { type: "CLASSIC_EVENT", roomId: ROOM, serverNow, you, table, events };
}

export function eventFrame(events: readonly classic.ClassicTableEvent[], table: TableView = playingTable(), you: Seat | null = 0, serverNow = 10_000, roomId = ROOM): Frame {
  return { type: "CLASSIC_EVENT", roomId, serverNow, you, table, events };
}

export function chatFrame(lines: readonly { id: string; at: number; text: string; name?: string; publicKey?: PublicKey; seat?: Seat | null }[], roomId = ROOM): Frame {
  return {
    type: "CLASSIC_CHAT",
    roomId,
    messages: lines.map((line) => ({ id: line.id, at: line.at, text: line.text, author: { name: line.name ?? "Anna", seat: line.seat === undefined ? 0 : line.seat, ...(line.publicKey === undefined ? {} : { publicKey: line.publicKey }) } }))
  };
}
