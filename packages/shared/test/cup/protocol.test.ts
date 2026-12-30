import { applyCommand, autoBid, autoMove, createPlayerSnapshot, createPublicSnapshot, type MultiplayerGameState } from "@domino-poker/core/multiplayer";
import { describe, expect, it } from "vitest";

import { maxIdentifierLength, parseClientMessage } from "../../src/clientMessages.js";
import {
  cupErrorCodes,
  cupTableChatErrorCodes,
  cupTableErrorCodes,
  cupTableReplyCodes,
  cupTableWatchErrorCodes,
  eyeErrorCodes,
  protocolErrorCodes
} from "../../src/errors.js";
import { CUP_TABLE_AUDIENCE } from "../../src/cup/audience.js";
import {
  CUP_CAPABILITY,
  CUP_MESSAGE_PREFIX,
  tableClientMessageSchema,
  tableResultView,
  tableServerMessageSchema,
  type PublicTableMessage,
  type SeatTableMessage,
  type TableChatMessage,
  type TableServerMessage
} from "../../src/cup/protocol.js";
import { PROTOCOL_VERSION } from "../../src/protocolVersion.js";
import { matchResult, publicTableView, seatTableView, type RoundRecord, type SeatAtTable, type TableKey } from "../../src/cup/table.js";
import { keyOf } from "./keys.js";

const SEED = Uint8Array.from({ length: 32 }, (_, i) => (i * 29 + 3) & 0xff);
const KEY: TableKey = { cupId: "cup-2026-W51", stage: 0, tableNo: 7 };

const SEATS: readonly [SeatAtTable, SeatAtTable, SeatAtTable, SeatAtTable] = [
  { kind: "user", seat: 0, userId: "ann", publicKey: keyOf("ann"), displayName: "Ann", avatar: "avatar-03", control: { control: "player", timeoutsInARow: 0 }, presence: "online" },
  { kind: "user", seat: 1, userId: "ben", publicKey: keyOf("ben"), displayName: "Ben", avatar: "custom:ben:17", control: { control: "player", timeoutsInARow: 1 }, presence: "offline" },
  { kind: "user", seat: 2, userId: "cid", publicKey: keyOf("cid"), displayName: "Cid", avatar: "avatar-01", control: { control: "player", timeoutsInARow: 0 }, presence: "offline" },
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
    for (const type of ["CUP_TABLE_BID", "CUP_TABLE_MOVE", "CUP_TABLE_OPEN_EYE", "CUP_TABLE_RESUME"]) {
      expect(parseClientMessage({ type, requestId: "r1", table: KEY, turnId: "0.1", bid: 1, tile: { side1: 1, side2: 2 }, seat: 1, back: 0 }).success, type).toBe(false);
    }
  });
});

describe("what a seated account may send", () => {
  const request = { requestId: "r1", table: KEY };
  const bid = { type: "CUP_TABLE_BID", ...request, turnId: "0.1", bid: 3 } as const;
  const move = { type: "CUP_TABLE_MOVE", ...request, turnId: "0.9", tile: { side1: 0, side2: 6 }, declaredNumber: 6 } as const;
  const press = { type: "CUP_TABLE_OPEN_EYE", ...request, turnId: "0.9", seat: 3, back: 6 } as const;
  const resume = { type: "CUP_TABLE_RESUME", ...request } as const;

  it("a bid, a move with or without a declared number, a press on a back, and \"I'm back\" are taken as they are", () => {
    const { declaredNumber: _declared, ...plainMove } = move;

    for (const message of [bid, move, plainMove, press, { ...press, seat: 0, back: 0 }, resume]) {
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
    ["a press on a seat that is not there", { ...press, seat: 4 }],
    ["a press on nobody", { ...press, seat: undefined }],
    ["a press on an eighth back", { ...press, back: 7 }],
    ["a press on a back below zero", { ...press, back: -1 }],
    ["a press without a back", { ...press, back: undefined }],
    ["a press without its turn", { ...press, turnId: undefined }],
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
    expect(tableResultView(result, SEATS)).toEqual({
      ranking: [
        { kind: "filler", seat: 3, points: 55, exactBids: 0, lastRoundPoints: 55 },
        { kind: "user", seat: 0, publicKey: keyOf("ann"), place: 1, points: 30, exactBids: 1, lastRoundPoints: 30 },
        { kind: "user", seat: 1, publicKey: keyOf("ben"), place: 2, points: 15, exactBids: 0, lastRoundPoints: 15 },
        { kind: "user", seat: 2, publicKey: keyOf("cid"), place: 3, points: 0, exactBids: 1, lastRoundPoints: 0 }
      ]
    });
  });

  it("cannot be made for seats that have a bot where the result has a person", () => {
    const [, ...rest] = SEATS;
    expect(() => tableResultView(result, [{ kind: "filler" }, ...rest])).toThrow("seat 0");
  });

  it("carries nothing drawn from the cup's seed", () => {
    const shown = JSON.stringify(tableResultView(result, SEATS));

    expect(JSON.stringify(result)).toContain("tieKey");
    expect(shown).not.toContain("tieKey");
    for (const seat of result.seats) {
      if (seat.kind === "user") {
        expect(shown).not.toContain(seat.tieKey);
      }
    }
  });

  it("rides in the table message once the match is over", () => {
    const message = overTheWire({ ...seatMessage(), result: tableResultView(result, SEATS) });

    expect(tableServerMessageSchema.parse(message)).toEqual(message);
  });

  it("a place is counted from 1", () => {
    const shown = tableResultView(result, SEATS);
    const withPlace = (place: number): unknown => ({
      ...seatMessage(),
      result: { ranking: shown.ranking.map((ranked) => (ranked.kind === "user" && ranked.place === 1 ? { ...ranked, place } : ranked)) }
    });

    expect(tableServerMessageSchema.safeParse(withPlace(1)).success).toBe(true);
    expect(tableServerMessageSchema.safeParse(withPlace(0)).success).toBe(false);
  });
});

// ---- the table's audience: those who watch, and what anyone at a table may say ----

/** The same instant of the same table as `seatMessage`, as a watcher is sent it. */
function publicMessage(): PublicTableMessage {
  const { view: _seatView, type: _type, ...rest } = seatMessage();
  return { type: "CUP_TABLE_PUBLIC", ...rest, view: publicTableView(KEY, SEATS, createPublicSnapshot(gameInPlay()), { kind: "play" }) };
}

describe("what a connection may ask about watching", () => {
  const watch = { type: "CUP_TABLE_WATCH", requestId: "r1", table: KEY } as const;
  const unwatch = { type: "CUP_TABLE_UNWATCH", requestId: "r2" } as const;

  it("to watch a table it names and to stop watching are taken as they are", () => {
    for (const message of [watch, unwatch]) {
      expect(tableClientMessageSchema.parse(overTheWire(message)), message.type).toEqual(message);
    }
  });

  it("fields the server does not know are dropped: nobody says who they are, and stopping names no table", () => {
    expect(tableClientMessageSchema.parse({ ...watch, seat: 0, userId: "ann" })).toEqual(watch);
    expect(tableClientMessageSchema.parse({ ...unwatch, table: KEY })).toEqual(unwatch);
  });

  it.each([
    ["watching without a table", { ...watch, table: undefined }],
    ["watching a table named by a string", { ...watch, table: "cup-2026-W51/0/7" }],
    ["watching table number zero", { ...watch, table: { ...KEY, tableNo: 0 } }],
    ["watching without a request id", { ...watch, requestId: undefined }],
    ["stopping without a request id", { type: "CUP_TABLE_UNWATCH" }],
    ["stopping with an empty request id", { ...unwatch, requestId: "" }],
    ["stopping with a request id too long to keep", { ...unwatch, requestId: "r".repeat(maxIdentifierLength + 1) }]
  ])("refuses %s", (_what, message) => {
    expect(tableClientMessageSchema.safeParse(message).success).toBe(false);
  });

  it("neither is a room message", () => {
    for (const message of [watch, unwatch]) {
      expect(message.type.startsWith(CUP_MESSAGE_PREFIX)).toBe(true);
      expect(parseClientMessage(message).success, message.type).toBe(false);
    }
  });
});

describe("a line a connection writes into a table's chat", () => {
  const say = { type: "CUP_TABLE_CHAT_SEND", requestId: "r3", table: KEY, text: "gl hf" } as const;

  it("names its table and carries a text, and is taken as it is", () => {
    expect(tableClientMessageSchema.parse(overTheWire(say))).toEqual(say);
  });

  it("says nothing of its author: who wrote it and in what role is not the client's to say", () => {
    expect(tableClientMessageSchema.parse({ ...say, author: { userId: "ann", role: "seat", seat: 0 }, name: "Ann", role: "seat" })).toEqual(say);
  });

  it("may hold any string: whether it is empty or too long is the chat's to say, with its own code", () => {
    expect(tableClientMessageSchema.safeParse({ ...say, text: "" }).success).toBe(true);
    expect(tableClientMessageSchema.safeParse({ ...say, text: "x".repeat(5000) }).success).toBe(true);
  });

  it.each([
    ["a line without a table", { ...say, table: undefined }],
    ["a line without text", { ...say, text: undefined }],
    ["a line whose text is not a string", { ...say, text: ["gl", "hf"] }],
    ["a line whose text is a tile", { ...say, text: { side1: 1, side2: 2 } }],
    ["a line without a request id", { ...say, requestId: undefined }]
  ])("refuses %s", (_what, message) => {
    expect(tableClientMessageSchema.safeParse(message).success).toBe(false);
  });

  it("is not a room message", () => {
    expect(say.type.startsWith(CUP_MESSAGE_PREFIX)).toBe(true);
    expect(parseClientMessage(say).success).toBe(false);
  });
});

describe("what a connection that watches is sent", () => {
  it("the public table message: the table as anyone sees it, with the version, the time and the hints the seats get", () => {
    const message = publicMessage();
    const seat = seatMessage();
    const { you: _you, ...seatsPublicPart } = seat.view;

    expect(tableServerMessageSchema.parse(overTheWire(message))).toEqual(overTheWire(message));
    expect(message.view).toEqual(seatsPublicPart);
    expect({ v: message.v, serverNow: message.serverNow, events: message.events }).toEqual({ v: seat.v, serverNow: seat.serverNow, events: seat.events });
    // One tile is on the table: the counts of the four hands are public, the hands are not.
    expect(message.view.seats.map((at) => at.handCount).sort()).toEqual([6, 7, 7, 7]);
    expect(JSON.stringify(message)).not.toContain("hand\"");
  });

  it("carries each person's avatar key with the seat, and a seat without one is refused", () => {
    const message = overTheWire(publicMessage()) as PublicTableMessage;
    expect(message.view.seats.map((at) => (at.kind === "user" ? at.avatar : null))).toEqual(["avatar-03", "custom:ben:17", "avatar-01", null]);
    const [first, ...rest] = message.view.seats;
    const { avatar: _avatar, ...bare } = first as Extract<typeof first, { kind: "user" }>;
    expect(tableServerMessageSchema.safeParse({ ...message, view: { ...message.view, seats: [bare, ...rest] } }).success).toBe(false);
  });

  it("tells a person by their public key: an account id in its place is refused", () => {
    const message = overTheWire(publicMessage()) as PublicTableMessage;
    expect(message.view.seats.map((at) => (at.kind === "user" ? at.publicKey : null))).toEqual([keyOf("ann"), keyOf("ben"), keyOf("cid"), null]);
    const [first, ...rest] = message.view.seats;
    const byId = { ...first, publicKey: "01234567-89ab-4def-8123-456789abcdef" };
    expect(tableServerMessageSchema.safeParse({ ...message, view: { ...message.view, seats: [byId, ...rest] } }).success).toBe(false);
  });

  it("has no place for a hand: one that carries a viewer's part is not a public message at all", () => {
    const message = overTheWire(publicMessage()) as PublicTableMessage;
    const seat = overTheWire(seatMessage()) as SeatTableMessage;

    expect(tableServerMessageSchema.safeParse({ ...message, view: seat.view }).success).toBe(false);
    expect(tableServerMessageSchema.safeParse({ ...message, view: { ...message.view, you: { seat: 0, hand: [] } } }).success).toBe(false);
    // And a seat's message is never read as a public one: it is not a seat's message without its viewer's part.
    expect(tableServerMessageSchema.safeParse({ ...seat, view: message.view }).success).toBe(false);
    // The compiler refuses it before the wire does.
    // @ts-expect-error a seat's view is not a public view: it has a hand.
    const leak: PublicTableMessage = { ...message, view: seat.view };
    expect(leak.type).toBe("CUP_TABLE_PUBLIC");
  });

  it("anything else planted in it is dropped by the schema, as in a seat's message", () => {
    const message = overTheWire(publicMessage()) as PublicTableMessage;
    const planted = {
      ...message,
      masterSeed: "00ff",
      hand: [{ side1: 6, side2: 6 }],
      view: {
        ...message.view,
        hands: [[{ side1: 6, side2: 6 }]],
        seats: message.view.seats.map((seat) => ({ ...seat, hand: [{ side1: 6, side2: 6 }], tieKey: "ab" })),
        game: { ...message.view.game, seed: "s", players: [{ hand: [] }] }
      }
    };

    expect(tableServerMessageSchema.parse(planted)).toEqual(message);
  });

  it("carries the result once the match is over, and must have a view and a version", () => {
    const result = tableResultView(matchResult({ key: KEY, seats: SEATS, masterSeed: SEED, rounds: ROUNDS }), SEATS);
    const over = overTheWire({ ...publicMessage(), result });
    const { view: _view, ...withoutView } = publicMessage();
    const { v: _v, ...withoutVersion } = publicMessage();

    expect(tableServerMessageSchema.parse(over)).toEqual(over);
    expect(tableServerMessageSchema.safeParse(overTheWire(withoutView)).success).toBe(false);
    expect(tableServerMessageSchema.safeParse(overTheWire(withoutVersion)).success).toBe(false);
    expect(tableServerMessageSchema.safeParse(overTheWire({ ...publicMessage(), v: -1 })).success).toBe(false);
  });

  it("its result and its hints are a seat's, to the field: a seed planted in the result is dropped, and a hint that is not one is refused", () => {
    const result = tableResultView(matchResult({ key: KEY, seats: SEATS, masterSeed: SEED, rounds: ROUNDS }), SEATS);
    const over = overTheWire({ ...publicMessage(), result }) as PublicTableMessage;

    expect(tableServerMessageSchema.parse({ ...over, result: { ...over.result, masterSeed: "00ff", tieKeys: ["ab"] } })).toEqual(over);
    expect(tableServerMessageSchema.safeParse({ ...over, result: "ann won" }).success).toBe(false);
    expect(tableServerMessageSchema.safeParse({ ...over, events: [{ type: "hand", seat: 0, tiles: [{ side1: 6, side2: 6 }] }] }).success).toBe(false);
    expect(tableServerMessageSchema.safeParse({ ...over, events: "none" }).success).toBe(false);
  });

  it("that it stopped watching because its account was seated at a table", () => {
    const ended = { type: "CUP_TABLE_WATCH_ENDED", ...KEY, reason: "seated" } as const;

    expect(tableServerMessageSchema.parse(overTheWire(ended))).toEqual(ended);
    expect(tableServerMessageSchema.safeParse({ ...ended, reason: "because" }).success).toBe(false);
    expect(tableServerMessageSchema.safeParse({ type: "CUP_TABLE_WATCH_ENDED", reason: "seated" }).success).toBe(false);
    expect(tableServerMessageSchema.parse({ ...ended, seat: 2, hand: [{ side1: 6, side2: 6 }] })).toEqual(ended);
  });
});

describe("a line of a table's chat", () => {
  const bySeat: TableChatMessage = { id: "m1", at: 2_500, text: "gl", author: { role: "seat", publicKey: keyOf("ann"), name: "Ann", seat: 0 } };
  const byWatcher: TableChatMessage = { id: "m2", at: 2_600, text: "go Ann", author: { role: "spectator", publicKey: keyOf("eve"), name: "eve" } };

  it("carries an id, the time, the text and its author with a role; a seat's line says which seat", () => {
    const one = { type: "CUP_TABLE_CHAT_MESSAGE", ...KEY, message: bySeat } as const;
    const history = { type: "CUP_TABLE_CHAT_HISTORY", ...KEY, messages: [bySeat, byWatcher] } as const;

    expect(tableServerMessageSchema.parse(overTheWire(one))).toEqual(one);
    expect(tableServerMessageSchema.parse(overTheWire(history))).toEqual(history);
    expect(tableServerMessageSchema.parse({ type: "CUP_TABLE_CHAT_HISTORY", ...KEY, messages: [] })).toEqual({ type: "CUP_TABLE_CHAT_HISTORY", ...KEY, messages: [] });
  });

  it.each<[string, unknown]>([
    ["a seat's line without its seat", { ...bySeat, author: { role: "seat", publicKey: keyOf("ann"), name: "Ann" } }],
    ["a seat that is not at a table of four", { ...bySeat, author: { ...bySeat.author, seat: 4 } }],
    ["a role the chat does not know", { ...byWatcher, author: { ...byWatcher.author, role: "admin" } }],
    ["an author without an account", { ...byWatcher, author: { role: "spectator", name: "eve" } }],
    ["an author without a name", { ...byWatcher, author: { role: "spectator", publicKey: keyOf("eve") } }],
    ["a line without text", { ...byWatcher, text: undefined }],
    ["a text that is not a string", { ...byWatcher, text: { side1: 1, side2: 2 } }],
    ["a line without its time", { ...byWatcher, at: undefined }],
    ["a line without an id", { ...byWatcher, id: undefined }],
    ["a line without an author", { ...byWatcher, author: undefined }]
  ])("is not %s", (_what, message) => {
    expect(tableServerMessageSchema.safeParse({ type: "CUP_TABLE_CHAT_MESSAGE", ...KEY, message }).success).toBe(false);
    expect(tableServerMessageSchema.safeParse({ type: "CUP_TABLE_CHAT_HISTORY", ...KEY, messages: [message] }).success).toBe(false);
  });

  it("a watcher's line has no seat, and nothing else rides in a line", () => {
    const planted = { ...byWatcher, hand: [{ side1: 1, side2: 2 }], author: { ...byWatcher.author, seat: 2, ip: "10.0.0.1" } };

    expect(tableServerMessageSchema.parse({ type: "CUP_TABLE_CHAT_MESSAGE", ...KEY, message: planted, to: "ann" })).toEqual({
      type: "CUP_TABLE_CHAT_MESSAGE",
      ...KEY,
      message: byWatcher
    });
  });

  it("nothing else rides in a seat's line or beside the lines so far", () => {
    const planted = { ...bySeat, tile: { side1: 1, side2: 2 }, author: { ...bySeat.author, hand: [{ side1: 1, side2: 2 }], bid: 3 } };
    const history = { type: "CUP_TABLE_CHAT_HISTORY", ...KEY, messages: [bySeat] };

    expect(tableServerMessageSchema.parse({ ...history, messages: [planted], masterSeed: "00ff", view: {} })).toEqual(history);
  });

  it("names its table", () => {
    expect(tableServerMessageSchema.safeParse({ type: "CUP_TABLE_CHAT_MESSAGE", message: bySeat }).success).toBe(false);
    expect(tableServerMessageSchema.safeParse({ type: "CUP_TABLE_CHAT_HISTORY", messages: [] }).success).toBe(false);
  });
});

describe("why a table refuses to be watched or to take a line", () => {
  it("each rule has a code of its own, and an answer may carry any of them", () => {
    expect(cupTableWatchErrorCodes).toEqual([
      "CUP_TABLE_WATCH_NOT_LIVE",
      "CUP_TABLE_WATCH_OWN_TABLE",
      "CUP_TABLE_WATCH_STILL_PLAYING",
      "CUP_TABLE_WATCH_FULL"
    ]);
    expect(cupTableChatErrorCodes).toEqual([
      "CUP_TABLE_CHAT_BAD_TEXT",
      "CUP_TABLE_CHAT_RATE_LIMITED",
      "CUP_TABLE_CHAT_BUSY",
      "CUP_TABLE_CHAT_NOT_AT_TABLE"
    ]);
    expect(cupTableReplyCodes).toEqual([...cupTableErrorCodes, ...cupTableWatchErrorCodes, ...cupTableChatErrorCodes]);
    expect(new Set(cupTableReplyCodes).size).toBe(14);
    for (const code of cupTableReplyCodes) {
      const refusal = { type: "CUP_TABLE_REPLY", requestId: "r1", ok: false, code };
      expect(tableServerMessageSchema.parse(refusal), code).toEqual(refusal);
    }
  });

  it("a pressed back is refused with the codes of every other game", () => {
    expect(eyeErrorCodes).toHaveLength(3);
    for (const code of eyeErrorCodes) {
      const refusal = { type: "CUP_TABLE_REPLY", requestId: "r1", ok: false, code };
      expect(tableServerMessageSchema.parse(refusal), code).toEqual(refusal);
    }
  });

  it("they are the table's own, apart from every other list of codes", () => {
    const others: readonly string[] = [...cupErrorCodes, ...protocolErrorCodes];
    expect(cupTableReplyCodes.filter((code) => others.includes(code))).toEqual([]);
    expect(cupTableReplyCodes.filter((code) => !code.startsWith("CUP_TABLE_"))).toEqual([]);
  });
});

describe("CUP_TABLE_AUDIENCE: the numbers of watching and of the chat", () => {
  it("are the ones the design names, and cannot be changed", () => {
    expect(CUP_TABLE_AUDIENCE).toEqual({
      maxWatchers: 200,
      chat: { maxLength: 200, authorIntervalMs: 3_000, tableMessagesPerSecond: 5, historySize: 30 }
    });
    expect(() => {
      (CUP_TABLE_AUDIENCE.chat as { maxLength: number }).maxLength = 1;
    }).toThrow(TypeError);
    expect(() => {
      (CUP_TABLE_AUDIENCE as { maxWatchers: number }).maxWatchers = 1;
    }).toThrow(TypeError);
  });
});
