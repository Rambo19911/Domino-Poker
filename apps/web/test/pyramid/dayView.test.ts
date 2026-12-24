import { parsePublicKey, type PyramidDay, type PyramidRow } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { bestRows, circleWords, clearedLine, standingOf } from "../../lib/pyramid/dayView";
import type { SavedGame } from "../../lib/pyramid/saved";
import { pyramidTexts } from "../../lib/pyramid/texts";
import type { PyramidData } from "../../lib/pyramid/usePyramidDay";

const t = pyramidTexts("en");
const DAY: PyramidDay = { day: "20261224", par: 4, pockets: 2, serverNow: 0, endsAt: 1, run: null, top: [], me: null };

const ready = (run: PyramidDay["run"], guestGame: SavedGame | null = null): PyramidData => ({ status: "ready", day: { ...DAY, run }, guestGame });
const cleared = (parks: number, place = 2): PyramidData => ready({ status: "cleared", parks, undos: 0, timeMs: 154_000, place });
const guest = (result?: SavedGame["result"]): PyramidData => ready(null, { day: "20261224", moves: [], undos: 0, startedAt: 5, result });

const words = (data: PyramidData) => circleWords(standingOf(data), "Daily Pyramid", t);
const line = (data: PyramidData) => {
  const standing = standingOf(data);
  return standing.kind === "cleared" ? clearedLine(standing, t) : null;
};

describe("the words with the circle", () => {
  it("are the name until the day's pyramid is opened, whatever is known of it", () => {
    for (const data of [{ status: "loading" }, { status: "failed" }, ready(null)] as const) {
      expect(words(data)).toEqual({ wheel: "Daily Pyramid", plate: "Daily Pyramid", spoken: "Daily Pyramid" });
    }
  });

  it("say that it is being played, for an account by the server and for a guest by this browser", () => {
    for (const data of [ready({ status: "open", startedAt: 5 }), guest()]) {
      expect(words(data)).toEqual({ wheel: "In play", plate: "In play", spoken: "Daily Pyramid. In play" });
    }
  });

  it("say how it was cleared on the wheel, and one word on a phone", () => {
    expect(words(cleared(4))).toEqual({ wheel: "Cleared with the minimum", plate: "Cleared", spoken: "Daily Pyramid. Cleared with the minimum" });
    expect(words(cleared(5))).toEqual({ wheel: "Cleared, 1 over the minimum", plate: "Cleared", spoken: "Daily Pyramid. Cleared, 1 over the minimum" });
    expect(words(guest({ parks: 6, timeMs: 1 })).wheel).toBe("Cleared, 2 over the minimum");
  });
});

describe("the result in the layer", () => {
  it("has the parks and the time, and the place of an account only", () => {
    expect(standingOf(cleared(5))).toEqual({ kind: "cleared", parks: 5, over: 1, timeMs: 154_000, place: 2 });
    expect(standingOf(guest({ parks: 4, timeMs: 9 }))).toEqual({ kind: "cleared", parks: 4, over: 0, timeMs: 9, place: null });
  });

  it("is told in a line, with the place for an account", () => {
    expect(line(cleared(4))).toBe("The minimum: nobody can use fewer parks. You are number 2 today.");
    expect(line(cleared(6, 12))).toBe("2 over the minimum. You are number 12 today.");
    expect(line(guest({ parks: 4, timeMs: 9 }))).toBe("The minimum: nobody can use fewer parks.");
  });
});

describe("the best of the day", () => {
  const row = (place: number): PyramidRow => ({ place, publicKey: parsePublicKey(String(place % 10).repeat(32))!, username: `P${place}`, avatar: "avatar-01", parks: 4, timeMs: place });
  const top = Array.from({ length: 10 }, (_, nth) => row(nth + 1));
  const places = (day: Partial<PyramidDay>) => bestRows({ ...DAY, ...day }).map(({ place }) => place);

  it("are the first ten", () => {
    expect(places({ top })).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(places({ top: top.slice(0, 2) })).toEqual([1, 2]);
  });

  it("have the player in the tenth's place, with their own number, when they are not among them", () => {
    expect(places({ top, me: row(37) })).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 37]);
  });
});
