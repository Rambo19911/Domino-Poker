// @vitest-environment happy-dom
import type { MatchReview } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { REVIEW_ENGINE_VERSION } from "../../lib/review/gameAnalysis";
import { keepAnalysis, keptAnalysis } from "../../lib/review/keptAnalyses";
import { openReview, recentGames, type ReviewViewer } from "../../lib/review/openReview";
import { keepSpReview } from "../../lib/review/spReviews";
import { foundBid } from "./findings";
import { playBoth } from "./randomGames";

const { single, rounds } = playBoth(0);
const review: MatchReview = { matchId: "m1", rounds, seat: 0, names: ["Marta", null, null, null], decisions: [...single.decisions], playedRounds: [...single.playedRounds] };
const OWNER = ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage", "bot.sage.match-analyst"];
const viewer = (owned: ReviewViewer["owned"]): ReviewViewer => ({ owned, getToken: () => "token-1" });

/** What the server answers by path; a missing path is 404 and a number is that status. */
let server: Record<string, unknown>;
let asked: string[];

beforeEach(() => {
  localStorage.clear();
  server = { "/review/m1": review };
  asked = [];
  vi.stubGlobal("fetch", async (url: string) => {
    const { pathname } = new URL(url);
    asked.push(pathname);
    const answer = server[pathname] ?? 404;
    return typeof answer === "number" ? Response.json({ error: "no" }, { status: answer }) : Response.json(answer);
  });
});
afterEach(() => vi.unstubAllGlobals());

describe("opening a finished game", () => {
  it("gives its owner the game, from wherever it is kept", async () => {
    keepSpReview({ finishedAt: 1, placement: 1, review: { ...review, matchId: "sp-1" } }, "key-1");
    expect(await openReview({ from: "table", review }, viewer(OWNER))).toEqual({ kind: "game", review });
    expect(await openReview({ from: "browser", matchId: "sp-1", account: "key-1" }, viewer(OWNER))).toEqual({ kind: "game", review: { ...review, matchId: "sp-1" } });
    expect(asked).toEqual([]);
    expect(await openReview({ from: "server", matchId: "m1" }, viewer(OWNER))).toEqual({ kind: "game", review });
  });

  it("gives everybody else the example, whatever they ask for, and asks for no game", async () => {
    keepSpReview({ finishedAt: 1, placement: 1, review }, null);
    for (const owned of [[], ["bot.supportHuman"], ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage"]]) {
      for (const source of [{ from: "table", review }, { from: "browser", matchId: "m1", account: null }, { from: "server", matchId: "m1" }, { from: "example" }] as const) {
        expect(await openReview(source, viewer(owned))).toEqual({ kind: "example" });
      }
    }
    expect(asked).toEqual([]);
  });

  it("asks what is owned where that is not known yet, and gives no game while nobody says so", async () => {
    server["/store/owned"] = { owned: OWNER };
    expect((await openReview({ from: "table", review }, viewer(null))).kind).toBe("game");
    server["/store/owned"] = { owned: [] };
    expect((await openReview({ from: "table", review }, viewer(null))).kind).toBe("example");
    server["/store/owned"] = 500;
    expect((await openReview({ from: "table", review }, viewer(null))).kind).toBe("failed");
  });

  it("tells a game that is gone from one that did not come", async () => {
    expect(await openReview({ from: "server", matchId: "other" }, viewer(OWNER))).toEqual({ kind: "gone" });
    expect(await openReview({ from: "browser", matchId: "other", account: null }, viewer(OWNER))).toEqual({ kind: "gone" });
    server["/review/m1"] = 503;
    expect(await openReview({ from: "server", matchId: "m1" }, viewer(OWNER))).toEqual({ kind: "failed" });
    server["/review/m1"] = { ...review, seat: 9 };
    expect(await openReview({ from: "server", matchId: "m1" }, viewer(OWNER))).toEqual({ kind: "failed" });
  });
});

describe("what the server found in a game", () => {
  const found = (loss: number) => ({ bids: [foundBid(1, loss)], moves: [] });
  let nth = 0;
  /** A game of its own each time: what the server said is known for as long as the page is open. */
  const played = (): string => {
    const matchId = `judged-${(nth += 1)}`;
    server[`/review/${matchId}`] = { ...review, matchId };
    return matchId;
  };

  it("is known as the game opens, and goes before what this browser found itself", async () => {
    const matchId = played();
    keepAnalysis(matchId, found(1));
    server[`/review/${matchId}/findings`] = { engine: REVIEW_ENGINE_VERSION, findings: found(2) };
    expect((await openReview({ from: "server", matchId }, viewer(OWNER))).kind).toBe("game");
    expect(keptAnalysis(matchId)).toEqual(found(2));
    // It outlives the page: the server forgets what it found after a month.
    const { games } = JSON.parse(localStorage.getItem("domino-poker-analyses")!) as { games: unknown[] };
    expect(games).toEqual([{ matchId, findings: found(2) }]);
  });

  it("is known by the name that a game of the league has in this browser", async () => {
    server["/review/league/20261230"] = { ...review, matchId: "league:20261230" };
    server["/review/league/20261230/findings"] = { engine: REVIEW_ENGINE_VERSION, findings: found(3) };
    await openReview({ from: "league", matchId: "league:20261230:key-7", day: "20261230" }, viewer(OWNER));
    expect(keptAnalysis("league:20261230:key-7")).toEqual(found(3));
    expect(keptAnalysis("league:20261230")).toBeNull();
  });

  it("is known also where the browser's storage takes nothing", async () => {
    const matchId = played();
    server[`/review/${matchId}/findings`] = { engine: REVIEW_ENGINE_VERSION, findings: found(4) };
    vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new DOMException("full", "QuotaExceededError"); } });
    await openReview({ from: "server", matchId }, viewer(OWNER));
    expect(keptAnalysis(matchId)).toEqual(found(4));
  });

  it.each([
    ["it waits", 404],
    ["it is not theirs to see", 403],
    ["the server fails", 500],
    ["another engine found it", { engine: REVIEW_ENGINE_VERSION - 1, findings: found(5) }],
    ["it makes no sense", { engine: REVIEW_ENGINE_VERSION, findings: {} }]
  ])("is nothing where %s: the game opens all the same", async (_what, answer) => {
    const matchId = played();
    server[`/review/${matchId}/findings`] = answer;
    expect((await openReview({ from: "server", matchId }, viewer(OWNER))).kind).toBe("game");
    expect(keptAnalysis(matchId)).toBeNull();
  });
});

describe("a game of the weekly league", () => {
  const ofDay = (day: string, finishedAt: number) => ({ day, finishedAt, rounds: 7, points: 40, isDayOver: true });

  it("has a name of its own for each account of the browser, or one would be shown what was found in the other's", async () => {
    server["/review/recent"] = { games: [], league: [ofDay("20261230", 5)] };
    server["/review/league/20261230"] = { ...review, matchId: "league:20261230" };
    const names = await Promise.all(
      ["key-1", "key-2"].map(async (account) => {
        const { games } = await recentGames(account, () => "token-1");
        const opened = await openReview(games[0]!.source, viewer(OWNER));
        return [games[0]!.source.matchId, opened.kind === "game" && opened.review.matchId];
      })
    );
    expect(names.map(([listed, opened]) => listed === opened)).toEqual([true, true]);
    expect(names[0]).not.toEqual(names[1]);
  });

  it("stands among the others by when it ended, five in all, and is missing where the server knows no league", async () => {
    server["/review/recent"] = { games: [1, 3, 5].map((finishedAt) => ({ matchId: `m${finishedAt}`, finishedAt, rounds: 1, placement: 2 })), league: [ofDay("20261230", 6), ofDay("20261229", 4), ofDay("20261228", 2)] };
    const listed = async () => (await recentGames("key-1", () => "token-1")).games.map(({ finishedAt }) => finishedAt);
    expect(await listed()).toEqual([6, 5, 4, 3, 2]);
    server["/review/recent"] = { games: [] };
    expect(await recentGames("key-1", () => "token-1")).toEqual({ games: [], complete: true });
  });
});

describe("the recent games", () => {
  const played = (matchId: string, finishedAt: number) => ({ matchId, finishedAt, rounds: 1, placement: 2 });

  it("are the five latest of both kinds, the latest first", async () => {
    server["/review/recent"] = { games: [played("m9", 90), played("m5", 50), played("m1", 10)] };
    for (const at of [20, 40, 60, 80]) keepSpReview({ finishedAt: at, placement: 2, review: { ...review, matchId: `s${at / 10}` } }, "key-1");
    keepSpReview({ finishedAt: 99, placement: 1, review: { ...review, matchId: "of-another" } }, "key-2");
    const { games, complete } = await recentGames("key-1", () => "token-1");
    expect(games.map(({ source, finishedAt }) => [source.from, source.matchId, finishedAt])).toEqual([
      ["server", "m9", 90],
      ["browser", "s8", 80],
      ["browser", "s6", 60],
      ["server", "m5", 50],
      ["browser", "s4", 40]
    ]);
    expect(complete).toBe(true);
  });

  it("are those of the browser, and said not to be all, when the server does not answer", async () => {
    server["/review/recent"] = 500;
    keepSpReview({ finishedAt: 1, placement: 2, review }, "key-1");
    const { games, complete } = await recentGames("key-1", () => "token-1");
    expect(games.map(({ source }) => source.matchId)).toEqual(["m1"]);
    expect(complete).toBe(false);
  });
});
