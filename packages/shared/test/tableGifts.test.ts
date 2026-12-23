import { describe, expect, it } from "vitest";

import {
  classic,
  cup,
  errorPayloadSchema,
  GIFT_PRICES,
  giftErrorCodes,
  giftIdSchema,
  parseClientMessage,
  parseServerEvent,
  parseServerEventFanout,
  STORE_CATALOG
} from "../src/index.js";

const UUID = "6f1c1f0e-3f0a-4c55-9d3b-2b1f5c7f8a90";
const TABLE = { cupId: "cup-2026-W51", stage: 0, tableNo: 7 };

describe("what a player can give at a table", () => {
  it("is sixteen gifts at the prices of the plan", () => {
    expect(GIFT_PRICES).toEqual({
      "gift.espresso": 500,
      "gift.clover": 750,
      "gift.horseshoe": 1_000,
      "gift.rose": 1_500,
      "gift.bell": 2_000,
      "gift.truffles": 2_500,
      "gift.sundae": 3_000,
      "gift.cigar": 3_500,
      "gift.dice": 4_000,
      "gift.whiskey": 5_000,
      "gift.champagne": 6_000,
      "gift.mushroom": 7_000,
      "gift.watch": 8_500,
      "gift.one-one": 10_000,
      "gift.sapphire": 12_000,
      "gift.crown": 15_000
    });
    expect(giftIdSchema.options).toEqual(Object.keys(GIFT_PRICES));
  });

  it("is nothing that can be owned: no gift is in the store's catalogue", () => {
    expect(STORE_CATALOG.filter((item) => item.id.startsWith("gift."))).toEqual([]);
  });
});

const GAMES = [
  {
    game: "Domino Poker",
    ask: { type: "SEND_GIFT", toSeat: 2, giftId: "gift.rose", uuid: UUID },
    readAsk: (message: unknown) => {
      const read = parseClientMessage(message);
      return read.success ? read.message : undefined;
    },
    received: { type: "GIFT_RECEIVED", fromSeat: 0, toSeat: 3, giftId: "gift.crown" },
    readReceived: (message: unknown) => {
      const read = parseServerEvent(message);
      return read.success ? read.event : undefined;
    },
    refused: (code: string) => errorPayloadSchema.safeParse({ code, message: "x" }).success
  },
  {
    game: "Classic Domino",
    ask: { type: "CLASSIC_GIFT_SEND", roomId: "room", toSeat: 2, giftId: "gift.rose", uuid: UUID },
    readAsk: (message: unknown) => classic.classicClientMessageSchema.safeParse(message).data,
    received: { type: "CLASSIC_GIFT", roomId: "room", fromSeat: 0, toSeat: 3, giftId: "gift.crown" },
    readReceived: (message: unknown) => classic.classicServerMessageSchema.safeParse(message).data,
    refused: (code: string) => classic.classicServerMessageSchema.safeParse({ type: "CLASSIC_ERROR", code, roomId: "room" }).success
  },
  {
    game: "a cup table",
    ask: { type: "CUP_TABLE_GIFT_SEND", requestId: "r1", table: TABLE, toSeat: 2, giftId: "gift.rose", uuid: UUID },
    readAsk: (message: unknown) => cup.tableClientMessageSchema.safeParse(message).data,
    received: { type: "CUP_TABLE_GIFT", ...TABLE, fromSeat: 0, toSeat: 3, giftId: "gift.crown" },
    readReceived: (message: unknown) => cup.tableServerMessageSchema.safeParse(message).data,
    refused: (code: string) => cup.tableServerMessageSchema.safeParse({ type: "CUP_TABLE_REPLY", requestId: "r1", ok: false, code }).success
  }
] as const;

describe.each(GAMES)("a gift on the wire of $game", ({ ask, readAsk, received, readReceived, refused }) => {
  it("is asked for by its id, the seat it is for and the sender's own uuid: a price or a sender the client adds is not read", () => {
    expect(readAsk({ ...ask, price: 1, fromSeat: 1, userId: "u1" })).toEqual(ask);
    expect(readAsk({ ...ask, uuid: UUID.toUpperCase() })).toEqual(ask);
  });

  it.each([{ giftId: "gift.nope" }, { giftId: "toString" }, { giftId: undefined }, { toSeat: 4 }, { toSeat: -1 }, { toSeat: 1.5 }, { toSeat: undefined }, { uuid: "again" }, { uuid: undefined }])(
    "is no request with %j",
    (wrong) => {
      expect(readAsk({ ...ask, ...wrong })).toBeUndefined();
    }
  );

  it("is received with the two seats and nothing of who sits there", () => {
    expect(readReceived(received)).toEqual(received);
    for (const wrong of [{ giftId: "gift.newer" }, { fromSeat: 4 }, { toSeat: undefined }]) {
      expect(readReceived({ ...received, ...wrong }), JSON.stringify(wrong)).toBeUndefined();
    }
  });

  it("is refused with the same codes as in every other game", () => {
    expect(giftErrorCodes).toEqual(["gift_rate_limited", "insufficient_coins", "gift_mismatch"]);
    expect(giftErrorCodes.every(refused)).toBe(true);
  });
});

it("a gift at a Domino Poker table is told through another server too", () => {
  const event = { type: "GIFT_RECEIVED", fromSeat: 0, toSeat: 3, giftId: "gift.crown" };
  expect(parseServerEventFanout({ kind: "player", playerId: "p", event }).success).toBe(true);
});

/** The gift beside a seat, as each game's schema reads what the server sent. */
describe("the gift a seat shows", () => {
  const shown = { giftId: "gift.rose", count: 2 };
  const bot = { kind: "bot" };
  const classicSeat = (seat: object): unknown => {
    const room = { id: "room", state: "PLAYING", target: 50, entryFee: 0, ownerSeat: 0, seats: [seat, bot, bot, bot] };
    const read = classic.classicServerMessageSchema.parse({ type: "CLASSIC_ROOM", serverNow: 1, room, you: null });
    return read.type === "CLASSIC_ROOM" ? read.room.seats[0] : undefined;
  };
  const person = { kind: "human", name: "Ann", avatar: null, publicKey: null, pending: false, away: false };

  it.each([person, bot, { kind: "leaverBot" }])("in a Classic room, beside %j", (seat) => {
    expect(classicSeat({ ...seat, gift: shown })).toEqual({ ...seat, gift: shown });
    expect(classicSeat(seat)).toEqual(seat);
  });

  it("one the client does not know costs it the gift and not the room", () => {
    for (const gift of [{ giftId: "gift.newer", count: 1 }, { giftId: "gift.rose", count: 0 }, "gift.rose", null]) {
      expect(classicSeat({ ...bot, gift }), JSON.stringify(gift)).toEqual(bot);
    }
  });
});
