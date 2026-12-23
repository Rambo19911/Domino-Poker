// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { keepSpReview, readSpReviews, type SpReview } from "../../lib/review/spReviews";
import { playBoth } from "./randomGames";

const KEY = "domino-poker-sp-reviews";
/** Any whole game will do. */
const { decisions } = playBoth(0).single;
const game = (matchId: string, finishedAt = 1): SpReview => ({ finishedAt, placement: 2, review: { matchId, rounds: 1, seat: 0, names: ["Marta", "AI 1", "AI 2", "AI 3"], decisions: [...decisions] } });
const stored = () => JSON.parse(localStorage.getItem(KEY)!) as { version: number; games: { packed: { rounds: Record<string, unknown>[] } }[] };
const ids = () => readSpReviews().map(({ review }) => review.matchId);

/** From now on the storage takes nothing longer than `room`. (The one of the test's browser cannot be spied on.) */
function fillUpTo(room: number): void {
  const storage = localStorage;
  const setItem = vi.fn((key: string, value: string) => {
    if (value.length > room) throw new DOMException("full", "QuotaExceededError");
    storage.setItem(key, value);
  });
  vi.stubGlobal("localStorage", { getItem: (key: string) => storage.getItem(key), setItem });
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe("the games against the computer that the browser keeps", () => {
  it("are the last five, the latest first, whole", () => {
    expect(readSpReviews()).toEqual([]);
    for (const id of ["a", "b", "c", "d", "e", "f"]) keepSpReview(game(id));
    expect(ids()).toEqual(["f", "e", "d", "c", "b"]);
    expect(readSpReviews()[0]).toEqual(game("f"));
  });

  it("leave out whatever is broken, and only that", () => {
    keepSpReview(game("good"));
    const { version, games } = stored();
    const [good] = games as [(typeof games)[number]];
    const [round] = good.packed.rounds as [Record<string, unknown>];
    const spoil = (change: object) => ({ ...good, packed: { ...good.packed, rounds: [{ ...round, ...change }] } });
    const plays = String(round.plays).split(" ");
    const broken: unknown[] = [
      null,
      5,
      {},
      { ...good, placement: 0 },
      { ...good, seed: "s" },
      spoil({ bids: "123" }),
      spoil({ bids: "8000" }),
      spoil({ hand: "77".repeat(7) }),
      spoil({ extra: 1 }),
      spoil({ plays: "" }),
      // In form these are fine, but no such round can be played.
      spoil({ plays: [...plays].reverse().join(" ") }),
      spoil({ lead: (Number(round.lead) + 1) % 4 }),
      { ...good, packed: { ...good.packed, matchId: "" } },
      { ...good, packed: { ...good.packed, names: ["Marta"] } }
    ];
    for (const one of broken) {
      localStorage.setItem(KEY, JSON.stringify({ version, games: [one, good] }));
      expect(ids(), JSON.stringify(one)).toEqual(["good"]);
    }
    localStorage.setItem(KEY, JSON.stringify({ version, games: [null, good] }));
    keepSpReview(game("next"));
    expect(ids()).toEqual(["next", "good"]);
  });

  it("are not read when another version wrote them", () => {
    keepSpReview(game("a"));
    const { version, games } = stored();
    for (const other of [{ version: version + 1, games }, { games }, games]) {
      localStorage.setItem(KEY, JSON.stringify(other));
      expect(readSpReviews()).toEqual([]);
    }
  });

  it.each(["", "{", "null", '"text"', "{}"])("are none when the browser holds %j, and the next one is kept", (text) => {
    localStorage.setItem(KEY, text);
    expect(readSpReviews()).toEqual([]);
    keepSpReview(game("next"));
    expect(ids()).toEqual(["next"]);
  });

  it("make room for the latest one when the storage is full, the oldest first", () => {
    for (const id of ["a", "b"]) keepSpReview(game(id));
    const room = localStorage.getItem(KEY)!.length;
    keepSpReview(game("c"));
    fillUpTo(room);
    keepSpReview(game("d"));
    expect(ids()).toEqual(["d", "c"]);
  });

  it("stay as they were when there is no room for even one, and nothing breaks", () => {
    keepSpReview(game("a"));
    fillUpTo(0);
    expect(() => keepSpReview(game("b"))).not.toThrow();
    expect(ids()).toEqual(["a"]);
  });
});
