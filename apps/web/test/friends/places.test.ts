import type { social } from "@domino-poker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { friendTexts } from "../../lib/friends/texts";
import { feeOf, nearestFirst, nearness, tableAt, whereWords } from "../../lib/friends/places";
import type { Locale } from "../../lib/i18n";
import { keyOf } from "../publicKey";

const games = vi.hoisted(() => ({ classic: true, fives: true }));
vi.mock("../../lib/classic/classicSwitch", () => ({
  get CLASSIC_ON() {
    return games.classic;
  }
}));
vi.mock("../../lib/fives/fivesSwitch", () => ({
  get FIVES_ON() {
    return games.fives;
  }
}));

/** Where a friend is, as the server tells it: what stands under the name, and which table Join leads to. */

const at = (place: social.Place | null) => ({ u: keyOf("anna"), friend: true, online: true, place }) as const;
const says = (place: social.Place | null, locale: Locale = "en") => whereWords(at(place), friendTexts(locale), locale);
const waiting = (kind: "poker" | "classic" | "fives", fee: number | null = 0) =>
  ({ kind, state: "waiting", taken: 2, seats: 4, join: fee === null ? null : { roomId: "room-1", fee } }) as const;

afterEach(() => {
  games.classic = true;
  games.fives = true;
});

describe("a friend in a private room", () => {
  it("has the words and no Join", () => {
    expect(says({ kind: "private" })).toBe("In a private room");
    expect(tableAt(at({ kind: "private" }))).toBeNull();
  });
});

describe("where a friend is", () => {
  it("is said in the reader's language, with the names of the games as they are", () => {
    expect(says(waiting("poker"))).toBe("Domino Poker, 2 of 4");
    expect(says(waiting("fives"))).toBe("All Fives, 2 of 4");
    expect(says({ kind: "classic", state: "playing" })).toBe("Classic Domino, playing");
    expect(says({ kind: "cup" })).toBe("Weekly Challenge, playing");
    expect(says({ kind: "league" })).toBe("Weekly League, playing");
    expect(says({ kind: "league" }, "lv")).toBe("Nedēļas līga, spēlē");
    expect(says({ kind: "classic", state: "playing" }, "lv")).toContain("Classic Domino");
    expect(says({ kind: "private" }, "lv")).toBe(friendTexts("lv")("inPrivateRoom"));
  });

  it("is nothing to say of who is at no table: that they are here is told by the dot", () => {
    expect([whereWords(null, friendTexts("en"), "en"), says(null)]).toEqual([null, null]);
  });
});

describe("the table Join leads to", () => {
  it("is the friend's own, in each of the three games, for coins too", () => {
    for (const game of ["poker", "classic", "fives"] as const) expect(tableAt(at(waiting(game, 200)))).toEqual({ game, roomId: "room-1" });
  });

  it("is there only where the server says so", () => {
    for (const place of [null, waiting("poker", null), { kind: "poker", state: "playing" }, { kind: "cup" }, { kind: "league" }] as const) expect(tableAt(at(place))).toBeNull();
    expect(tableAt(null)).toBeNull();
  });

  it("is none in a game this page does not have", () => {
    games.classic = false;
    games.fives = false;
    expect(tableAt(at(waiting("classic")))).toBeNull();
    expect(tableAt(at(waiting("fives")))).toBeNull();
    expect(tableAt(at(waiting("poker")))).not.toBeNull();
  });
});

describe("the entry fee of a friend's table", () => {
  it("is told while there is a seat for it, and only where there is one", () => {
    expect(feeOf(at(waiting("poker", 1_000)))).toBe(1_000);
    expect(feeOf(at(waiting("poker", 0)))).toBeNull();
    expect(feeOf(at(waiting("poker", null)))).toBeNull();
    expect(feeOf(at({ kind: "private" }))).toBeNull();
    expect(feeOf(at(null))).toBeNull();
    expect(feeOf(null)).toBeNull();
  });
});

describe("the order of a list", () => {
  const people = ["Zoe", "ādams", "Adam", "ben", "Player 10", "Player 9"].map((name) => ({ u: keyOf(name.replace("ā", "aa")), name, avatar: "avatar-01" }));
  const names = (here: Readonly<Record<string, social.Place | null>> | null, { locale = "en" as Locale, canJoin = true } = {}) => {
    const near = here && people.map(({ name }) => nearness(name in here ? at(here[name]!) : null, canJoin));
    return nearestFirst(people, near, locale).map(({ name }) => name);
  };

  it("is by name, as the reader's language has it, and who is online comes first", () => {
    expect(names({})).toEqual(["Adam", "ādams", "ben", "Player 9", "Player 10", "Zoe"]);
    expect(names({ Zoe: null, ben: null })).toEqual(["ben", "Zoe", "Adam", "ādams", "Player 9", "Player 10"]);
  });

  it("begins with those one can join, before all others who are online", () => {
    expect(names({ Adam: null, ben: { kind: "classic", state: "playing" }, Zoe: waiting("poker"), "Player 10": waiting("fives", 500) })).toEqual(["Player 10", "Zoe", "Adam", "ben", "ādams", "Player 9"]);
    // A table that is full is only a place like any other.
    expect(names({ Adam: null, Zoe: waiting("poker", null) })).toEqual(["Adam", "Zoe", "ādams", "ben", "Player 9", "Player 10"]);
  });

  it("does not put a table first for who has one of their own to be at", () => {
    expect(names({ Adam: null, Zoe: waiting("poker") }, { canJoin: false })).toEqual(["Adam", "Zoe", "ādams", "ben", "Player 9", "Player 10"]);
  });

  it("is by name alone while it is not known who is online", () => {
    expect(names(null)).toEqual(names({}));
  });
});
