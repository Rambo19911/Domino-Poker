import type { social } from "@domino-poker/shared";
import { afterEach, describe, expect, it, vi } from "vitest";

import { friendTexts } from "../../lib/friends/texts";
import { onlineFirst, tableAt, whereWords } from "../../lib/friends/places";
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
    expect(whereWords(null, friendTexts("en"), "en")).toBe("Offline");
    expect(says(null)).toBe("Online");
    expect(says(waiting("poker"))).toBe("Domino Poker, 2 of 4");
    expect(says(waiting("fives"))).toBe("All Fives, 2 of 4");
    expect(says({ kind: "classic", state: "playing" })).toBe("Classic Domino, playing");
    expect(says({ kind: "cup" })).toBe("Weekly Challenge, playing");
    expect(says({ kind: "classic", state: "playing" }, "lv")).toContain("Classic Domino");
    expect(says({ kind: "private" }, "lv")).toBe(friendTexts("lv")("inPrivateRoom"));
  });
});

describe("the table Join leads to", () => {
  it("is the friend's own, in each of the three games, for coins too", () => {
    for (const game of ["poker", "classic", "fives"] as const) expect(tableAt(at(waiting(game, 200)))).toEqual({ game, roomId: "room-1" });
  });

  it("is there only where the server says so", () => {
    for (const place of [null, waiting("poker", null), { kind: "poker", state: "playing" }, { kind: "cup" }] as const) expect(tableAt(at(place))).toBeNull();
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

describe("the order of a list", () => {
  const people = ["Zoe", "ādams", "Adam", "ben", "Player 10", "Player 9"].map((name) => ({ u: keyOf(name.replace("ā", "aa")), name, avatar: "avatar-01" }));
  const names = (online: readonly string[] | null, locale: Locale = "en") => {
    const here = online && new Set(people.filter(({ name }) => online.includes(name)).map(({ u }) => u));
    return onlineFirst(people, here, locale).map(({ name }) => name);
  };

  it("is by name, as the reader's language has it, and who is online comes first", () => {
    expect(names([])).toEqual(["Adam", "ādams", "ben", "Player 9", "Player 10", "Zoe"]);
    expect(names(["Zoe", "ben"])).toEqual(["ben", "Zoe", "Adam", "ādams", "Player 9", "Player 10"]);
  });

  it("is by name alone while it is not known who is online", () => {
    expect(names(null)).toEqual(names([]));
  });
});
