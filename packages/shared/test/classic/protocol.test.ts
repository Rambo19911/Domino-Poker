import { CLASSIC_CONFIG } from "@domino-poker/core/classic";
import { describe, expect, it } from "vitest";

import { parsePublicKey } from "../../src/avatarCatalog.js";
import { maxIdentifierLength } from "../../src/clientMessages.js";
import { MAX_ENTRY_FEE } from "../../src/economy.js";
import {
  CLASSIC_CAPABILITY,
  CLASSIC_MESSAGE_PREFIX,
  classicClientMessageSchema,
  classicCloseReasons,
  classicErrorCodes,
  classicServerMessageSchema,
  type ClassicRoomView
} from "../../src/classic/protocol.js";

const parse = (frame: unknown) => classicClientMessageSchema.safeParse(frame);
const accepts = (frame: unknown): boolean => parse(frame).success;

const KEY = parsePublicKey("0123456789abcdef0123456789abcdef");
const ROOM: ClassicRoomView = {
  id: "8f9c2f43-5d8e-4c58-9d0b-1c2e3f4a5b6c",
  state: "WAITING",
  target: 100,
  entryFee: 50,
  ownerSeat: 0,
  seats: [
    { kind: "human", name: "Ann", avatar: "avatar-03", publicKey: KEY, pending: false, away: false },
    { kind: "human", name: "#12345", avatar: null, publicKey: null, pending: true, away: false },
    { kind: "bot" },
    { kind: "free" }
  ],
  expiresAt: 3_600_000
};

describe("the Classic protocol: a match's result in the room", () => {
  const result = (payout: unknown, more: Partial<ClassicRoomView> = {}) => ({ type: "CLASSIC_ROOM", serverNow: 1, you: 0, room: { ...ROOM, state: "RESULT", expiresAt: undefined, decideBy: 30_000, payout, ...more } });
  const accepted = (payout: unknown, more: Partial<ClassicRoomView> = {}): boolean => classicServerMessageSchema.safeParse(result(payout, more)).success;

  it("says what each seat was paid of the pot, and what nobody was", () => {
    const payout = { shares: [140, 0, 60, 0], burned: 0 };
    const parsed = classicServerMessageSchema.parse(result(payout));
    expect(parsed.type === "CLASSIC_ROOM" && parsed.room.payout).toEqual(payout);
    expect(accepted({ shares: [0, 15, 0, 0], burned: 35 })).toBe(true);
  });

  it("has a payout in the result of a match for coins, and nowhere else: a client need not guess whether coins were at stake", () => {
    const payout = { shares: [140, 0, 60, 0], burned: 0 };
    expect(accepted(undefined)).toBe(false);
    expect(accepted(undefined, { entryFee: 0 })).toBe(true);
    expect(accepted(payout, { entryFee: 0 })).toBe(false);
    // The smallest fee is a fee.
    expect(accepted(payout, { entryFee: 1 })).toBe(true);
    expect(accepted(undefined, { entryFee: 1 })).toBe(false);
    for (const state of ["WAITING", "COUNTDOWN", "PLAYING", "REMATCH"] as const) {
      expect(accepted(payout, { state }), state).toBe(false);
      expect(accepted(undefined, { state }), state).toBe(true);
    }
  });

  it("refuses a payout that is not four whole shares and a whole burn, none below zero", () => {
    expect(accepted({ shares: [140, 60, 0], burned: 0 })).toBe(false);
    expect(accepted({ shares: [140, 60, 0, 0, 0], burned: 0 })).toBe(false);
    expect(accepted({ shares: [140, 60, 0, 0] })).toBe(false);
    expect(accepted({ burned: 0 })).toBe(false);
    expect(accepted({ shares: [140, -1, 0, 0], burned: 0 })).toBe(false);
    expect(accepted({ shares: [140.5, 0, 0, 0], burned: 0 })).toBe(false);
    expect(accepted({ shares: [140, 60, 0, 0], burned: -1 })).toBe(false);
    expect(accepted({ shares: [140, 60, 0, 0], burned: 0.5 })).toBe(false);
  });
});

describe("the Classic protocol: what a client may send", () => {
  it("is named by its own capability and prefix, and every message type carries the prefix", () => {
    expect(CLASSIC_CAPABILITY).toBe("classic1");
    expect(CLASSIC_MESSAGE_PREFIX).toBe("CLASSIC_");
    const types = classicClientMessageSchema.options.map((option) => option.shape.type.value);
    expect(types).toEqual([
      "CLASSIC_LIST_SUBSCRIBE",
      "CLASSIC_LIST_UNSUBSCRIBE",
      "CLASSIC_CREATE",
      "CLASSIC_VIEW",
      "CLASSIC_UNVIEW",
      "CLASSIC_SIT",
      "CLASSIC_LEAVE",
      "CLASSIC_ADD_BOT",
      "CLASSIC_REMOVE_BOT",
      "CLASSIC_PLAY",
      "CLASSIC_PLAY_AGAIN",
      "CLASSIC_CHAT",
      "CLASSIC_REACTION_SEND",
      "CLASSIC_GIFT_SEND"
    ]);
    const [classicMessages] = classicServerMessageSchema.options;
    const serverTypes = classicMessages.options.map((option) => option.shape.type.value);
    expect(serverTypes.slice(0, 4)).toEqual(["CLASSIC_ROOMS", "CLASSIC_ROOM", "CLASSIC_ROOM_CLOSED", "CLASSIC_ERROR"]);
  });

  it("creates a room only with a target the rules allow and a whole, non-negative fee", () => {
    const { min, max, step } = CLASSIC_CONFIG.target;
    for (let target = min; target <= max; target += step) {
      expect(accepts({ type: "CLASSIC_CREATE", target, entryFee: 0 }), `target ${target}`).toBe(true);
    }
    for (const target of [min - step, min + 1, max + step, 100.5]) {
      expect(accepts({ type: "CLASSIC_CREATE", target, entryFee: 0 }), `target ${target}`).toBe(false);
    }
    expect(accepts({ type: "CLASSIC_CREATE", target: 100, entryFee: MAX_ENTRY_FEE })).toBe(true);
    for (const entryFee of [-1, 0.5, MAX_ENTRY_FEE + 1, "10"]) {
      expect(accepts({ type: "CLASSIC_CREATE", target: 100, entryFee }), `fee ${String(entryFee)}`).toBe(false);
    }
  });

  it("names the room in every command about one, so a command for a room left cannot land on the next", () => {
    const roomId = "room-1";
    for (const type of ["CLASSIC_LEAVE", "CLASSIC_PLAY_AGAIN"]) {
      expect(accepts({ type, roomId }), type).toBe(true);
      expect(accepts({ type }), type).toBe(false);
    }
    // A leave said late names the match it was pressed in, or says that there was none.
    expect(parse({ type: "CLASSIC_LEAVE", roomId, pressedIn: "room-1:m2" }).data).toHaveProperty("pressedIn", "room-1:m2");
    expect(parse({ type: "CLASSIC_LEAVE", roomId, pressedIn: null }).data).toHaveProperty("pressedIn", null);
    expect(accepts({ type: "CLASSIC_LEAVE", roomId, pressedIn: 2 })).toBe(false);
    for (const type of ["CLASSIC_SIT", "CLASSIC_ADD_BOT", "CLASSIC_REMOVE_BOT"]) {
      for (const seat of [0, 1, 2, 3]) {
        expect(accepts({ type, roomId, seat }), `${type} ${seat}`).toBe(true);
      }
      for (const seat of [-1, 4, 1.5, "1"]) {
        expect(accepts({ type, roomId, seat }), `${type} ${String(seat)}`).toBe(false);
      }
      expect(accepts({ type, seat: 0 }), type).toBe(false);
    }
    expect(accepts({ type: "CLASSIC_VIEW", roomId })).toBe(true);
    expect(accepts({ type: "CLASSIC_VIEW", roomId: "" })).toBe(false);
    expect(accepts({ type: "CLASSIC_VIEW", roomId: "x".repeat(maxIdentifierLength + 1) })).toBe(false);
  });

  it("plays a tile at an end of the line on the turn the client saw", () => {
    const play = { type: "CLASSIC_PLAY", roomId: "r", turnId: 3, tile: { side1: 6, side2: 4 }, end: "left" };
    expect(accepts(play)).toBe(true);
    expect(accepts({ ...play, end: "middle" })).toBe(false);
    expect(accepts({ ...play, tile: { side1: 7, side2: 0 } })).toBe(false);
    expect(accepts({ ...play, turnId: -1 })).toBe(false);
    expect(accepts({ type: "CLASSIC_CHAT", roomId: "r", text: "hi" })).toBe(true);
  });

  it("drops what a message does not name", () => {
    const parsed = parse({ type: "CLASSIC_SIT", roomId: "r", seat: 2, entryId: "forged", userId: "someone-else" });
    expect(parsed.success && parsed.data).toEqual({ type: "CLASSIC_SIT", roomId: "r", seat: 2 });
  });
});

describe("the Classic protocol: what a client is sent", () => {
  it("a room view says which seat is the viewer's, or none", () => {
    for (const you of [0, null]) {
      const message = { type: "CLASSIC_ROOM", serverNow: 5, room: ROOM, you };
      expect(classicServerMessageSchema.parse(message)).toEqual(message);
    }
  });

  it("a seat shows a person by name, avatar and public key only: no account id, no entry id", () => {
    const leaky = { ...ROOM, seats: [{ ...ROOM.seats[0], userId: "u-1", entryId: "r:e0:s0" }, ...ROOM.seats.slice(1)] };
    const parsed = classicServerMessageSchema.parse({ type: "CLASSIC_ROOM", serverNow: 5, room: leaky, you: null });
    expect(parsed.type === "CLASSIC_ROOM" && parsed.room.seats[0]).toEqual(ROOM.seats[0]);
  });

  it("a seat without a key, from a server from before keys were told, or with an id in its place has none", () => {
    for (const publicKey of [undefined, "01234567-89ab-4def-8123-456789abcdef"]) {
      const room = JSON.parse(JSON.stringify({ ...ROOM, seats: [{ ...ROOM.seats[0], publicKey }, ...ROOM.seats.slice(1)] })) as unknown;
      const parsed = classicServerMessageSchema.parse({ type: "CLASSIC_ROOM", serverNow: 5, room, you: null });
      expect(parsed.type === "CLASSIC_ROOM" && parsed.room.seats[0]).toEqual({ ...ROOM.seats[0], publicKey: null });
    }
  });

  describe("what a person wears", () => {
    const [ann, ...others] = ROOM.seats;
    const seatOf = (extra: Record<string, unknown>) => {
      const parsed = classicServerMessageSchema.parse({ type: "CLASSIC_ROOM", serverNow: 1, you: 0, room: { ...ROOM, seats: [{ ...ann, ...extra }, ...others] } });
      return parsed.type === "CLASSIC_ROOM" ? parsed.room.seats[0] : undefined;
    };

    it("comes with their seat, and a server that does not say it is understood as before", () => {
      expect(seatOf({ loadout: { frame: "frame.gold-casino" } })).toEqual({ ...ann, loadout: { frame: "frame.gold-casino" } });
      expect(seatOf({})).toEqual(ann);
    });

    it("never costs the message it came in: what is not understood is left out", () => {
      for (const loadout of ["gold", 7, null, []]) expect(seatOf({ loadout }), JSON.stringify(loadout)).toEqual(ann);
      expect(seatOf({ loadout: { frame: "frame.from-next-year", back: 5, secret: "x", title: undefined } })).toEqual({ ...ann, loadout: {} });
    });

    it("is dropped, like any field a client does not know, so an older client reads the seat as it always did", () => {
      expect(seatOf({ somethingNewer: { any: "thing" } })).toEqual(ann);
    });

    it.each(["bot", "leaverBot"])("comes with the seat of a bot in the same way (%s)", (kind) => {
      const read = (extra: Record<string, unknown>) => {
        const parsed = classicServerMessageSchema.parse({ type: "CLASSIC_ROOM", serverNow: 1, you: 0, room: { ...ROOM, seats: [...ROOM.seats.slice(0, 3), { kind, ...extra }] } });
        return parsed.type === "CLASSIC_ROOM" ? parsed.room.seats[3] : undefined;
      };
      expect(read({ loadout: { back: "back.royal-velvet" } })).toEqual({ kind, loadout: { back: "back.royal-velvet" } });
      expect(read({})).toEqual({ kind });
      expect(read({ loadout: "gold" })).toEqual({ kind });
    });
  });

  it("closes a room for one of five reasons and refuses with a code, never a sentence", () => {
    expect(classicCloseReasons).toEqual(["owner_left", "owner_gone", "expired", "maintenance", "admin"]);
    for (const reason of classicCloseReasons) {
      expect(classicServerMessageSchema.safeParse({ type: "CLASSIC_ROOM_CLOSED", roomId: "r", reason }).success).toBe(true);
    }
    // So an end that a released page does not know is told beside a reason it does.
    expect(classicServerMessageSchema.safeParse({ type: "CLASSIC_ROOM_CLOSED", roomId: "r", reason: "bored" }).success).toBe(false);
    expect(classicServerMessageSchema.parse({ type: "CLASSIC_ROOM_CLOSED", roomId: "r", reason: "owner_left", gameOver: true })).toMatchObject({ gameOver: true });
    for (const code of classicErrorCodes) {
      expect(classicServerMessageSchema.safeParse({ type: "CLASSIC_ERROR", code }).success).toBe(true);
    }
    expect(classicServerMessageSchema.safeParse({ type: "CLASSIC_ERROR", code: "Something went wrong" }).success).toBe(false);
  });

  it("lists rooms as summaries: the owner, the stakes and the four seats", () => {
    const message = {
      type: "CLASSIC_ROOMS",
      serverNow: 9,
      rooms: [{ id: ROOM.id, owner: { name: "Ann", avatar: "avatar-03", publicKey: KEY }, target: 100, entryFee: 50, state: "PLAYING", seats: ROOM.seats }]
    };
    expect(classicServerMessageSchema.parse(message)).toEqual(message);
    expect(classicServerMessageSchema.safeParse({ ...message, rooms: [{ ...message.rooms[0], state: "CLOSED" }] }).success).toBe(false);
  });
});
