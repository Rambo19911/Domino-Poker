import type { FriendLists } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { cardOffer } from "../../lib/friends/cardOffer";
import { keyOf } from "../publicKey";

/** What a card offers, from who looks, whose it is, and the reader's lists. */

const ME = keyOf("me");
const ANNA = keyOf("Anna");
const NOBODY: FriendLists = { friends: [], asked: [], asking: [], blocked: [], code: "K7QM2X" };
const people = (...names: readonly string[]) => names.map((name) => ({ u: keyOf(name), name, avatar: "avatar-01" }));
const annaOn = (list: "friends" | "asked" | "asking" | "blocked"): FriendLists => ({ ...NOBODY, [list]: people("Ben", "Anna", "Carl") });

describe("the card of somebody else", () => {
  it.each([
    ["a stranger can be asked, or blocked", { ...NOBODY, friends: people("Ben"), asked: people("Carl") }, { says: null, deeds: ["ask"], more: ["block"] }],
    ["who was asked: the ask can be taken back", annaOn("asked"), { says: "asked", deeds: ["remove"], more: ["block"] }],
    ["who asks: no and yes, and here they can be blocked", annaOn("asking"), { says: "wantsToBe", deeds: ["decline", "accept"], more: ["block"] }],
    ["a friend: nothing with one press", annaOn("friends"), { says: "areFriends", deeds: [], more: ["remove", "block"] }],
    ["who is blocked can only be let back in", annaOn("blocked"), { says: "youBlocked", deeds: ["unblock"], more: [] }]
  ] as const)("%s", (_name, lists, offer) => {
    expect(cardOffer(ME, ANNA, lists)).toEqual({ is: "between", ...offer });
  });

  it("keeps its place while the lists are not known", () => {
    expect(cardOffer(ME, ANNA, null)).toEqual({ is: "unknown" });
  });

  it("offers a guest nothing, whatever is known, but for the way to an account where there is one", () => {
    expect(cardOffer(null, ANNA, null)).toEqual({ is: "nothing" });
    expect(cardOffer(null, ANNA, annaOn("friends"))).toEqual({ is: "nothing" });
    expect(cardOffer(null, ANNA, null, true)).toEqual({ is: "register" });
    expect(cardOffer(ME, ANNA, null, true)).toEqual({ is: "unknown" });
  });
});

describe("one's own card", () => {
  it("has the own link, whose code may not be known yet, and never an ask", () => {
    expect(cardOffer(ME, ME, null)).toEqual({ is: "ownLink", code: null });
    expect(cardOffer(ME, ME, NOBODY)).toEqual({ is: "ownLink", code: "K7QM2X" });
    expect(cardOffer(ME, ME, { ...NOBODY, code: "" })).toEqual({ is: "ownLink", code: null });
  });
});
