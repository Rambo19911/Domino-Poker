import { describe, expect, it } from "vitest";

import {
  FREE_REACTIONS,
  STORE_CATALOG,
  errorPayloadSchema,
  parseClientMessage,
  parseServerEvent,
  parseServerEventFanout,
  reactionIdSchema,
  reactionPack
} from "../src/index.js";

const ALL = reactionIdSchema.options;
const PACKS = STORE_CATALOG.filter((item) => item.kind === "sticker_pack").map((item) => item.id);

describe("what a player can react with", () => {
  it("is twelve emojis that need nothing, and four stickers of each pack in the catalogue", () => {
    expect(FREE_REACTIONS.join(" ")).toBe("🙂 😄 😁 😂 🤣 😅 😉 😎 🤔 😮 🥳 😏");
    expect(FREE_REACTIONS.map(reactionPack)).toEqual(FREE_REACTIONS.map(() => undefined));

    const stickers = ALL.filter((id) => reactionPack(id) !== undefined);
    expect(stickers).toHaveLength(ALL.length - FREE_REACTIONS.length);
    expect(PACKS.map((pack) => stickers.filter((id) => reactionPack(id) === pack).length)).toEqual([4, 4, 4, 4]);
    expect(stickers.every((id) => /^sticker\.[a-z-]+$/.test(id))).toBe(true);
    expect(new Set(ALL).size).toBe(28);
  });

  it("names the pack a sticker comes in", () => {
    expect(reactionPack("sticker.sleepy")).toBe("stickers.moods");
    expect(reactionPack("sticker.bravo")).toBe("stickers.respect");
    expect(reactionPack("sticker.detective")).toBe("stickers.attitude");
    expect(reactionPack("sticker.victory")).toBe("stickers.big-moments");
  });

  it("is nothing else: another emoji, a pack, a name of its own, or no text at all", () => {
    for (const wrong of ["🏆", "stickers.moods", "sticker.nope", "sleepy", "", "toString", 5, null, undefined, ["🙂"]]) {
      expect(reactionIdSchema.safeParse(wrong).success, String(wrong)).toBe(false);
    }
  });
});

describe("a reaction on the wire", () => {
  it("is asked for by its id alone: a seat or an account the client adds is not read", () => {
    expect(parseClientMessage({ type: "SEND_REACTION", reactionId: "sticker.bravo", seat: 3, userId: "u1" })).toEqual({
      success: true,
      message: { type: "SEND_REACTION", reactionId: "sticker.bravo" }
    });
    expect(parseClientMessage({ type: "SEND_REACTION", reactionId: "sticker.nope" }).success).toBe(false);
    expect(parseClientMessage({ type: "SEND_REACTION" }).success).toBe(false);
  });

  it("is received with the seat it came from, on this server and through another one", () => {
    const received = { type: "REACTION_RECEIVED", seat: 3, reactionId: "🙂" };
    expect(parseServerEvent(received)).toEqual({ success: true, event: received });
    expect(parseServerEventFanout({ kind: "player", playerId: "p", event: received }).success).toBe(true);
  });

  it("is dropped by a client that cannot show it: a sticker newer than itself, or a seat no table has", () => {
    for (const wrong of [{ seat: 0, reactionId: "sticker.newer" }, { seat: 4, reactionId: "🙂" }, { seat: -1, reactionId: "🙂" }, { reactionId: "🙂" }]) {
      expect(parseServerEvent({ type: "REACTION_RECEIVED", ...wrong }).success).toBe(false);
    }
  });

  it("is refused with a code of its own", () => {
    for (const code of ["reaction_not_owned", "reaction_rate_limited"]) {
      expect(errorPayloadSchema.safeParse({ code, message: "x" }).success).toBe(true);
    }
  });
});
