import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Counting } from "../../src/league/LeagueStore.js";
import { RatingRecorder } from "../../src/league/RatingRecorder.js";
import { OutcomeRecorder, type RatedGame } from "../../src/storage/OutcomeRecorder.js";
import type { MatchSeatRecord } from "../../src/storage/StoragePort.js";

const NOW = 1_800_000_000_000;
const seat = (nr: number, more: Partial<MatchSeatRecord> = {}): MatchSeatRecord => ({ seatIndex: nr, corePlayerId: String(nr + 1), kind: "human", userId: `u${nr}`, ...more });
const FOUR = [0, 1, 2, 3].map((nr) => seat(nr));
const STANDINGS = ["3", "1", "4", "2"];

describe("what the outcomes tell of a match that counts", () => {
  let told: RatedGame[];
  let outcomes: OutcomeRecorder;
  beforeEach(() => {
    told = [];
    outcomes = new OutcomeRecorder({ storage: { recordUserMatchOutcome: async () => true }, clock: () => NOW, onRatedGame: (game) => void told.push(game) });
  });
  const start = (players: readonly MatchSeatRecord[]): void => outcomes.matchStarted({ matchId: "m", seed: "s", numberOfRounds: 1, players, startedAt: 1 });
  const places = (): unknown => told.map(({ seats }) => seats.map(({ userId, place }) => [userId, place]));

  it("who sat there and their places, once", () => {
    start(FOUR);
    outcomes.gameOver("m", STANDINGS);
    outcomes.gameOver("m", STANDINGS);
    expect(told).toEqual([{ matchId: "m", endedAt: NOW, seats: [{ userId: "u0", place: 2 }, { userId: "u1", place: 4 }, { userId: "u2", place: 1 }, { userId: "u3", place: 3 }] }]);
  });

  it("no place for who has left, though the bot in their seat has won", () => {
    start(FOUR);
    outcomes.playerForfeited("m", "3");
    outcomes.gameOver("m", STANDINGS);
    expect(places()).toEqual([[["u0", 2], ["u1", 4], ["u2", null], ["u3", 3]]]);
  });

  it.each([
    ["a bot", seat(3, { kind: "bot", userId: undefined })],
    ["a guest", seat(3, { userId: undefined })],
    ["the same account twice", seat(3, { userId: "u0" })]
  ])("nothing of one with %s", (_who, last) => {
    start([...FOUR.slice(0, 3), last]);
    outcomes.gameOver("m", STANDINGS);
    expect(told).toEqual([]);
  });

  it("nothing of one that everybody left, or that a stopping server ended", () => {
    for (const end of ["matchAbandoned", "forget"] as const) {
      start(FOUR);
      outcomes[end]("m");
      outcomes.gameOver("m", STANDINGS);
    }
    expect(told).toEqual([]);
  });
});

describe("the recorder of the ratings", () => {
  const game = (matchId: string): RatedGame => ({ matchId, endedAt: NOW, seats: [] });
  let left: RatedGame[];
  let calls: string[];
  let count: (game: RatedGame) => Promise<Counting>;
  let recorder: RatingRecorder;
  let logged: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    [left, calls] = [[], []];
    count = async () => "counted";
    logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    recorder = new RatingRecorder({
      store: {
        countGame: (one) => (calls.push(`count ${one.matchId}`), count(one)),
        uncountedGames: async (from, to) => (calls.push(`look ${(NOW - from) / 86_400_000} ${(NOW - to) / 1_000}`), left),
        ratingInGame: async (userId, matchId) => (calls.push(`read ${userId} ${matchId}`), { now: 1_006, change: 6 })
      },
      clock: () => NOW
    });
  });
  afterEach(() => vi.restoreAllMocks());

  /** A counting that ends when the test says so. */
  const slow = (): (() => void) => {
    let end = (): void => undefined;
    const ended = new Promise<Counting>((resolve) => (end = () => resolve("counted")));
    count = () => ended;
    return end;
  };

  it("lets who asks for a game wait until it is counted, and for no other game", async () => {
    const end = slow();
    recorder.record(game("m"));
    const asked = recorder.after("ann", "m");
    await recorder.after("ann", "other");
    expect(calls).toEqual(["count m", "read ann other"]);
    end();
    expect(await asked).toEqual({ now: 1_006, change: 6 });
    expect(calls.at(-1)).toBe("read ann m");
  });

  it("looks for games that ended in the last 14 days, but not in the last minute", async () => {
    await recorder.round();
    expect(calls).toEqual(["look 14 60"]);
  });

  it("one game that can not be counted keeps no other from it, and the log has only the kind of the failure", async () => {
    left = [game("bad"), game("good")];
    count = async ({ matchId }) => {
      if (matchId === "bad") throw Object.assign(new Error("row of ann"), { code: "40P01" });
      return "counted";
    };
    await recorder.round();
    expect(calls.slice(1)).toEqual(["count bad", "count good"]);
    expect(logged.mock.calls).toEqual([["[rating] a game waits: Error 40P01"]]);
  });

  it("a stop waits for what is being counted, and begins nothing more", async () => {
    const end = slow();
    left = [game("one"), game("two")];
    recorder.start();
    recorder.record(game("now"));
    await vi.waitFor(() => expect(calls).toContain("count one"));
    let isStopped = false;
    const stopped = recorder.stop().then(() => (isStopped = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(isStopped).toBe(false);
    end();
    await stopped;
    expect(calls.filter((call) => call.startsWith("count")).sort()).toEqual(["count now", "count one"]);
  });

  it("a stop waits for a game that has just ended also when no round runs", async () => {
    const end = slow();
    recorder.record(game("now"));
    let isStopped = false;
    const stopped = recorder.stop().then(() => (isStopped = true));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(isStopped).toBe(false);
    end();
    await stopped;
  });
});
