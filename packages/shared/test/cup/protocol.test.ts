import { applyCommand, autoBid, autoMove, createPlayerSnapshot, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { maxIdentifierLength, parseClientMessage } from "../../src/clientMessages.js";
import { cupErrorCodes, cupTableErrorCodes, protocolErrorCodes } from "../../src/errors.js";
import {
  CUP_CAPABILITY,
  CUP_MESSAGE_PREFIX,
  tableClientMessageSchema,
  tableResultView,
  tableServerMessageSchema,
  type SeatTableMessage,
  type TableServerMessage
} from "../../src/cup/protocol.js";
import { PROTOCOL_VERSION } from "../../src/protocolVersion.js";
import { matchResult, seatTableView, type RoundRecord, type SeatAtTable, type TableKey } from "../../src/cup/table.js";

const SEED = Uint8Array.from({ length: 32 }, (_, i) => (i * 29 + 3) & 0xff);
const KEY: TableKey = { cupId: "cup-2026-W51", stage: 0, tableNo: 7 };

const SEATS: readonly [SeatAtTable, SeatAtTable, SeatAtTable, SeatAtTable] = [
  { kind: "user", seat: 0, userId: "ann", displayName: "Ann", control: { control: "player", timeoutsInARow: 0 }, presence: "online" },
  { kind: "user", seat: 1, userId: "ben", displayName: "Ben", control: { control: "player", timeoutsInARow: 1 }, presence: "offline" },
  { kind: "user", seat: 2, userId: "cid", displayName: "Cid", control: { control: "player", timeoutsInARow: 0 }, presence: "offline" },
  { kind: "filler", seat: 3 }
];

const ROUNDS: readonly RoundRecord[] = [
  {
    round: 1,
    dealAttempt: 0,
    seats: [
      { bid: 2, tricksWon: 2, points: 30 },
      { bid: 1, tricksWon: 3, points: 15 },
      { bid: 0, tricksWon: 0, points: 0 },
      { bid: 3, tricksWon: 2, points: 55 }
    ]
  }
];

const GAME_ID = "cup-2026-W51:0:7";

/**
 * A game in which everyone has bid, one tile is on the table and the next turn
 * is open for a person: a view of it has every field a view can have.
 */
function gameInPlay(): MultiplayerGameState {
  let state: MultiplayerGameState | undefined;
  let turns = 0;
  const apply = (command: Parameters<typeof applyCommand>[1]): MultiplayerGameState => {
    const result = applyCommand(state, command);
    if (!result.nextState || result.errors.length > 0) {
      throw new Error(`${command.type} was refused: ${JSON.stringify(result.errors)}`);
    }
    return (state = result.nextState);
  };
  const openTurn = (now: number): { readonly playerId: string; readonly turnId: string; readonly state: MultiplayerGameState } => {
    const turnId = `0.${(turns += 1)}`;
    const opened = apply({ type: "START_TURN", gameId: GAME_ID, requestId: `open-${turnId}`, turnId, now });
    return { playerId: opened.currentTurn!.playerId, turnId, state: opened };
  };
  apply({ type: "CREATE_GAME", gameId: GAME_ID, requestId: "create", seed: "protocol-seed", dealerIndex: 3, humanSeatIndices: [0, 1, 2], numberOfRounds: 3, turnDurationMs: 30_000 });
  for (let bids = 0; bids < 4; bids += 1) {
    const turn = openTurn(1_000);
    const { bid } = autoBid(turn.state, turn.playerId)!;
    apply({ type: "SUBMIT_BID", gameId: GAME_ID, requestId: `bid-${turn.turnId}`, playerId: turn.playerId, turnId: turn.turnId, bid, now: 1_001 });
  }
  const lead = openTurn(1_500);
  const { tile, declaredNumber } = autoMove(lead.state, lead.playerId)!;
  apply({ type: "SUBMIT_MOVE", gameId: GAME_ID, requestId: "lead", playerId: lead.playerId, turnId: lead.turnId, tile, declaredNumber, now: 1_501 });
  return openTurn(2_000).state;
}

/** The table message for the seat whose turn it is. */
function seatMessage(): SeatTableMessage {
  const game = gameInPlay();
  return {
    type: "CUP_TABLE",
    v: 12,
    serverNow: 2_500,
    view: seatTableView(KEY, SEATS, createPlayerSnapshot(game, game.currentTurn!.playerId), { kind: "play" }),
    events: [
      { type: "turn", seat: 1 },
      { type: "bid", seat: 1, bid: 2 },
      { type: "move", seat: 2, tile: { side1: 3, side2: 5 }, declaredNumber: 5 },
      { type: "timeout", seat: 0 },
      { type: "trick", seat: 3 }
    ]
  };
}

/** What arrives at the other end of a socket. */
const overTheWire = (value: unknown): unknown => JSON.parse(JSON.stringify(value));

describe("the cup capability", () => {
  const hello = { type: "HELLO", protocolVersion: PROTOCOL_VERSION, clientBuild: "dev", clientId: "c1" } as const;

  it("a client names it in HELLO without the protocol version changing", () => {
    expect(PROTOCOL_VERSION).toBe("1");
    expect(CUP_CAPABILITY).toBe("cup1");

    const parsed = parseClientMessage({ ...hello, capabilities: [CUP_CAPABILITY] });

    expect(parsed).toEqual({ success: true, message: { ...hello, capabilities: ["cup1"] } });
  });

  it("a HELLO without capabilities is what it always was", () => {
    expect(parseClientMessage(hello)).toEqual({ success: true, message: hello });
  });

  it("names the server does not know are let through; a list that is not short strings is refused", () => {
    expect(parseClientMessage({ ...hello, capabilities: ["cup1", "something-later"] }).success).toBe(true);
    expect(parseClientMessage({ ...hello, capabilities: [] }).success).toBe(true);

    expect(parseClientMessage({ ...hello, capabilities: "cup1" }).success).toBe(false);
    expect(parseClientMessage({ ...hello, capabilities: [1] }).success).toBe(false);
    expect(parseClientMessage({ ...hello, capabilities: Array.from({ length: 16 }, (_, i) => `c${i}`) }).success).toBe(true);
    expect(parseClientMessage({ ...hello, capabilities: Array.from({ length: 17 }, (_, i) => `c${i}`) }).success).toBe(false);
    expect(parseClientMessage({ ...hello, capabilities: ["c".repeat(32)] }).success).toBe(true);
    expect(parseClientMessage({ ...hello, capabilities: ["c".repeat(33)] }).success).toBe(false);
  });

  it("every cup message type starts with the prefix the gateway hands over by, and no room message does", () => {
    expect(CUP_MESSAGE_PREFIX).toBe("CUP_");
    for (const type of ["CUP_TABLE_BID", "CUP_TABLE_MOVE", "CUP_TABLE_RESUME"]) {
      expect(parseClientMessage({ type, requestId: "r1", table: KEY, turnId: "0.1", bid: 1, tile: { side1: 1, side2: 2 } }).success, type).toBe(false);
    }
  });
});

describe("what a seated account may send", () => {
  const request = { requestId: "r1", table: KEY };
  const bid = { type: "CUP_TABLE_BID", ...request, turnId: "0.1", bid: 3 } as const;
  const move = { type: "CUP_TABLE_MOVE", ...request, turnId: "0.9", tile: { side1: 0, side2: 6 }, declaredNumber: 6 } as const;
  const resume = { type: "CUP_TABLE_RESUME", ...request } as const;

  it("a bid, a move with or without a declared number, and \"I'm back\" are taken as they are", () => {
    const { declaredNumber: _declared, ...plainMove } = move;

    for (const message of [bid, move, plainMove, resume]) {
      expect(tableClientMessageSchema.parse(overTheWire(message)), message.type).toEqual(message);
    }
  });

  it("fields the server does not know are dropped, never passed on", () => {
    expect(tableClientMessageSchema.parse({ ...bid, userId: "someone-else", seat: 2 })).toEqual(bid);
    expect(tableClientMessageSchema.parse({ ...move, tile: { side1: 0, side2: 6, hidden: true } })).toEqual(move);
  });

  it.each([
    ["a bid above seven", { ...bid, bid: 8 }],
    ["a negative bid", { ...bid, bid: -1 }],
    ["a bid that is not whole", { ...bid, bid: 1.5 }],
    ["a bid without its turn", { ...bid, turnId: undefined }],
    ["a pip above six", { ...move, tile: { side1: 7, side2: 0 } }],
    ["a pip that is not whole", { ...move, tile: { side1: 2.5, side2: 0 } }],
    ["a declared number above six", { ...move, declaredNumber: 7 }],
    ["a move without a tile", { ...move, tile: undefined }],
    ["no request id", { ...resume, requestId: undefined }],
    ["an empty request id", { ...resume, requestId: "" }],
    ["a request id too long to keep", { ...resume, requestId: "r".repeat(maxIdentifierLength + 1) }],
    ["a turn id too long to keep", { ...bid, turnId: "t".repeat(maxIdentifierLength + 1) }],
    ["no table", { ...resume, table: undefined }],
    ["a table without its cup", { ...resume, table: { stage: 0, tableNo: 7 } }],
    ["a stage below zero", { ...resume, table: { ...KEY, stage: -1 } }],
    ["a stage that is not whole", { ...resume, table: { ...KEY, stage: 0.5 } }],
    ["table number zero", { ...resume, table: { ...KEY, tableNo: 0 } }],
    ["a table named by a string", { ...resume, table: "cup-2026-W51/0/7" }],
    ["a type the table does not know", { ...resume, type: "CUP_TABLE_PEEK" }],
    ["a room message", { type: "PING", clientTime: 1 }],
    ["nothing", null]
  ])("refuses %s", (_what, message) => {
    expect(tableClientMessageSchema.safeParse(message).success).toBe(false);
  });

  it("takes the longest ids it promises to", () => {
    const longest = "x".repeat(maxIdentifierLength);

    expect(tableClientMessageSchema.safeParse({ ...bid, requestId: longest, turnId: longest }).success).toBe(true);
    expect(tableClientMessageSchema.safeParse({ ...bid, bid: 0 }).success).toBe(true);
    expect(tableClientMessageSchema.safeParse({ ...bid, bid: 7 }).success).toBe(true);
    expect(tableClientMessageSchema.safeParse({ ...resume, table: { ...KEY, stage: 0, tableNo: 1 } }).success).toBe(true);
  });
});

describe("what a seated account's connection is sent", () => {
  it("the table message: the seat's whole view, hints by seat number, a version and the server's time", () => {
    const message = seatMessage();

    expect(message.view.game).toMatchObject({ turnId: "0.6", deadlineAt: 32_000, phase: "playing" });
    expect(message.view.game.currentTrick).toHaveLength(1);
    expect(message.view.game.leadTile).toBeDefined();
    expect(message.view.you.hand).toHaveLength(7);
    expect(message.view.you.seat).toBe(message.view.game.currentPlayerIndex);
    expect(tableServerMessageSchema.parse(overTheWire(message))).toEqual(overTheWire(message));
  });

  it("a table message always has a view, and its version is counted from 0", () => {
    const { view: _view, ...withoutView } = seatMessage();

    expect(tableServerMessageSchema.safeParse({ ...seatMessage(), v: 0 }).success).toBe(true);
    expect(tableServerMessageSchema.safeParse({ ...seatMessage(), v: -1 }).success).toBe(false);
    expect(tableServerMessageSchema.safeParse({ ...seatMessage(), v: 1.5 }).success).toBe(false);
    expect(tableServerMessageSchema.safeParse(withoutView).success).toBe(false);
  });

  it("the schema is the list of what may be on the wire: anything else in a message is dropped by it", () => {
    const message = overTheWire(seatMessage()) as SeatTableMessage;
    const planted = {
      ...message,
      masterSeed: "00ff",
      view: {
        ...message.view,
        hands: [[{ side1: 6, side2: 6 }]],
        seats: message.view.seats.map((seat) => ({ ...seat, hand: [{ side1: 6, side2: 6 }], tieKey: "ab" })),
        game: { ...message.view.game, seed: "s", players: [{ hand: [] }] },
        you: { ...message.view.you, dealSeed: "d" }
      },
      events: [{ type: "move", seat: 1, tile: { side1: 1, side2: 1 }, playerId: "2", hand: [] }]
    };

    const parsed = tableServerMessageSchema.parse(planted);

    expect(parsed).toEqual({ ...message, events: [{ type: "move", seat: 1, tile: { side1: 1, side2: 1 } }] });
    expect(parsed).not.toEqual(planted);
  });

  it("every moment a table can be in is a table message", () => {
    const message = seatMessage();
    for (const moment of [
      { kind: "countdown", startsAt: 60_000 },
      { kind: "dealing", until: 3_000 },
      { kind: "play" },
      { kind: "round_result", round: 2 },
      { kind: "round_result", round: 2, until: 8_000 },
      { kind: "over" }
    ] as const) {
      const sent = overTheWire({ ...message, view: { ...message.view, moment } });
      expect(tableServerMessageSchema.parse(sent), moment.kind).toEqual(sent);
    }
    const unknown = { ...message, view: { ...message.view, moment: { kind: "paused" } } };
    expect(tableServerMessageSchema.safeParse(overTheWire(unknown)).success).toBe(false);
  });

  it("a hint is one of five things and names a seat, never a player id", () => {
    const message = seatMessage();
    const withEvent = (event: unknown): unknown => overTheWire({ ...message, events: [event] });

    expect(tableServerMessageSchema.safeParse(withEvent({ type: "AUTO_PLAY_ENABLED", playerId: "2" })).success).toBe(false);
    expect(tableServerMessageSchema.safeParse(withEvent({ type: "bid", playerId: "2", bid: 1 })).success).toBe(false);
    expect(tableServerMessageSchema.safeParse(withEvent({ type: "bid", seat: 4, bid: 1 })).success).toBe(false);
    expect(tableServerMessageSchema.safeParse(withEvent({ type: "bid", seat: 3, bid: 1 })).success).toBe(true);
  });

  it("the answers: ok to a request, or a refusal with a code and the request id if it could be read", () => {
    const answers: TableServerMessage[] = [
      { type: "CUP_TABLE_REPLY", requestId: "r1", ok: true },
      { type: "CUP_TABLE_REPLY", requestId: "r1", ok: false, code: "CUP_TABLE_NOT_YOUR_TURN" },
      { type: "CUP_TABLE_REPLY", ok: false, code: "CUP_TABLE_BAD_REQUEST" },
      { type: "CUP_TABLE_CLOSED", ...KEY, v: 40 }
    ];
    for (const answer of answers) {
      expect(tableServerMessageSchema.parse(overTheWire(answer))).toEqual(answer);
    }

    expect(tableServerMessageSchema.safeParse({ type: "CUP_TABLE_REPLY", ok: true }).success).toBe(false);
    expect(tableServerMessageSchema.safeParse({ type: "CUP_TABLE_REPLY", requestId: "r1", ok: false }).success).toBe(false);
    expect(tableServerMessageSchema.safeParse({ type: "CUP_TABLE_REPLY", requestId: "r1", ok: false, code: "Sorry, not now." }).success).toBe(false);
    expect(tableServerMessageSchema.safeParse({ type: "CUP_TABLE_CLOSED", ...KEY }).success).toBe(false);
  });

  it("the codes of a refusal are the table's own, apart from every other list of codes", () => {
    expect(cupTableErrorCodes).toEqual([
      "CUP_TABLE_BAD_REQUEST",
      "CUP_TABLE_SIGN_IN_REQUIRED",
      "CUP_TABLE_NOT_SEATED",
      "CUP_TABLE_NOT_YOUR_TURN",
      "CUP_TABLE_TURN_PASSED",
      "CUP_TABLE_MOVE_REJECTED"
    ]);
    const others: readonly string[] = [...cupErrorCodes, ...protocolErrorCodes];
    expect(cupTableErrorCodes.filter((code) => others.includes(code))).toEqual([]);
  });
});

describe("tableResultView: the result a table's accounts are shown", () => {
  const result = matchResult({ key: KEY, seats: SEATS, masterSeed: SEED, rounds: ROUNDS });

  it("lists the seats best first with the places of people; a bot is listed and holds no place", () => {
    expect(tableResultView(result)).toEqual({
      ranking: [
        { kind: "filler", seat: 3, points: 55, exactBids: 0, lastRoundPoints: 55 },
        { kind: "user", seat: 0, userId: "ann", place: 1, points: 30, exactBids: 1, lastRoundPoints: 30 },
        { kind: "user", seat: 1, userId: "ben", place: 2, points: 15, exactBids: 0, lastRoundPoints: 15 },
        { kind: "user", seat: 2, userId: "cid", place: 3, points: 0, exactBids: 1, lastRoundPoints: 0 }
      ]
    });
  });

  it("carries nothing drawn from the cup's seed", () => {
    const shown = JSON.stringify(tableResultView(result));

    expect(JSON.stringify(result)).toContain("tieKey");
    expect(shown).not.toContain("tieKey");
    for (const seat of result.seats) {
      if (seat.kind === "user") {
        expect(shown).not.toContain(seat.tieKey);
      }
    }
  });

  it("rides in the table message once the match is over", () => {
    const message = overTheWire({ ...seatMessage(), result: tableResultView(result) });

    expect(tableServerMessageSchema.parse(message)).toEqual(message);
  });

  it("a place is counted from 1", () => {
    const shown = tableResultView(result);
    const withPlace = (place: number): unknown => ({
      ...seatMessage(),
      result: { ranking: shown.ranking.map((ranked) => (ranked.kind === "user" && ranked.place === 1 ? { ...ranked, place } : ranked)) }
    });

    expect(tableServerMessageSchema.safeParse(withPlace(1)).success).toBe(true);
    expect(tableServerMessageSchema.safeParse(withPlace(0)).success).toBe(false);
  });
});
