import { describe, expect, it } from "vitest";

import { classic, cup, reactionErrorCodes } from "../src/index.js";

/** Reactions on the wire of Classic Domino and of a cup table: the same rules in both. */

const TABLE = { cupId: "cup-2026-W51", stage: 0, tableNo: 7 };

const GAMES = [
  {
    game: "Classic Domino",
    client: classic.classicClientMessageSchema,
    server: classic.classicServerMessageSchema,
    ask: { type: "CLASSIC_REACTION_SEND", roomId: "room", reactionId: "sticker.bravo" },
    received: { type: "CLASSIC_REACTION", roomId: "room", seat: 3, reactionId: "🙂" },
    refusal: (code: string) => ({ type: "CLASSIC_ERROR", code, roomId: "room" })
  },
  {
    game: "a cup table",
    client: cup.tableClientMessageSchema,
    server: cup.tableServerMessageSchema,
    ask: { type: "CUP_TABLE_REACTION_SEND", requestId: "r1", table: TABLE, reactionId: "sticker.bravo" },
    received: { type: "CUP_TABLE_REACTION", ...TABLE, seat: 3, reactionId: "🙂" },
    refusal: (code: string) => ({ type: "CUP_TABLE_REPLY", requestId: "r1", ok: false, code })
  }
] as const;

describe.each(GAMES)("a reaction on the wire of $game", ({ client, server, ask, received, refusal }) => {
  it("is asked for by its id and its table: a seat or an account the client adds is not read", () => {
    expect(client.parse({ ...ask, seat: 2, userId: "u1" })).toEqual(ask);
    for (const reactionId of ["sticker.nope", "🏆", "stickers.respect", "", 5, null, undefined]) {
      expect(client.safeParse({ ...ask, reactionId }).success, String(reactionId)).toBe(false);
    }
  });

  it("is received with the seat it came from and nothing of who sits there", () => {
    expect(server.parse({ ...received, userId: "u1" })).toEqual(received);
  });

  it("is dropped by a client that cannot show it: a sticker newer than itself, or a seat no table has", () => {
    for (const wrong of [{ reactionId: "sticker.newer" }, { seat: 4 }, { seat: -1 }, { seat: undefined }]) {
      expect(server.safeParse({ ...received, ...wrong }).success, JSON.stringify(wrong)).toBe(false);
    }
  });

  it("is refused with the codes of every other game", () => {
    for (const code of reactionErrorCodes) expect(server.parse(refusal(code))).toEqual(refusal(code));
  });
});
