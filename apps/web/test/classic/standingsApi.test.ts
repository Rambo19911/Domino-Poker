import { afterEach, describe, expect, it, vi } from "vitest";

import { fetchClassicLeaderboard, fetchClassicStats } from "../../lib/classic/standingsApi";
import { PUBLIC_KEY } from "../publicKey";

/**
 * Classic Domino's leaderboard and a person's statistics, read over HTTP. What
 * the server answers is checked where it enters: a body that is not the shared
 * schema's is a failed read, never numbers on the screen.
 */

const row = { rank: 1, publicKey: PUBLIC_KEY, displayName: "Anna", avatar: "avatar-03", games: 12, wins: 9, winRate: 0.75 };
const stats = { games: 14, wins: 5, winRate: 5 / 14, points: 2310, roundsWon: 41, places: [5, 4, 2, 1], rated: { games: 6, wins: 3 } };

function answers(status: number, body: unknown) {
  const fetched = vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
  vi.stubGlobal("fetch", fetched);
  return fetched;
}

const asked = (fetched: ReturnType<typeof answers>): string => {
  const { pathname, search } = new URL(String(fetched.mock.calls[0]?.[0]));
  return `${pathname}${search}`;
};

afterEach(() => vi.unstubAllGlobals());

describe("the leaderboard's read", () => {
  it("asks the server's public route and gives its rows", async () => {
    const fetched = answers(200, [row]);
    expect(await fetchClassicLeaderboard()).toEqual({ kind: "ready", data: [row] });
    expect(asked(fetched)).toBe("/classic/leaderboard");
    expect(fetched.mock.calls[0]?.[1]?.method).toBe("GET");
  });

  it("names All Fives when that table is wanted, and leaves Classic Domino unnamed", async () => {
    const fives = answers(200, [row]);
    expect(await fetchClassicLeaderboard("fives")).toEqual({ kind: "ready", data: [row] });
    expect(asked(fives)).toBe("/classic/leaderboard?rules=fives");
    const own = answers(200, [row]);
    await fetchClassicLeaderboard("classic");
    expect(asked(own)).toBe("/classic/leaderboard");
  });

  it("gives an empty table as an empty table", async () => {
    answers(200, []);
    expect(await fetchClassicLeaderboard()).toEqual({ kind: "ready", data: [] });
  });

  it("drops what the schema does not name, so an account's id never reaches the screen", async () => {
    answers(200, [{ ...row, userId: "u-anna" }]);
    expect(await fetchClassicLeaderboard()).toEqual({ kind: "ready", data: [row] });
  });

  it.each([
    ["more wins than games", [{ ...row, wins: 13 }]],
    ["a row without a name", [{ ...row, displayName: "" }]],
    ["a row under the games needed", [{ ...row, games: 9, wins: 3 }]],
    ["no list at all", { rows: [row] }]
  ])("fails on %s", async (_, body) => {
    answers(200, body);
    expect(await fetchClassicLeaderboard()).toEqual({ kind: "failed" });
  });

  it.each([404, 429, 500])("fails on the server's %i", async (status) => {
    answers(status, { error: "x" });
    expect(await fetchClassicLeaderboard()).toEqual({ kind: "failed" });
  });

  it("fails without a connection", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("offline"))));
    expect(await fetchClassicLeaderboard()).toEqual({ kind: "failed" });
  });
});

describe("a person's statistics read", () => {
  it("asks for the signed-in account's own, by its sign-in alone, and gives its numbers", async () => {
    const fetched = answers(200, stats);
    expect(await fetchClassicStats("token-1")).toEqual({ kind: "ready", data: stats });
    expect(String(fetched.mock.calls[0]?.[0])).toMatch(/\/classic\/stats\/me$/u);
    expect(fetched.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: "Bearer token-1" });
  });

  it("asks for the same account's own of All Fives", async () => {
    const fetched = answers(200, stats);
    expect(await fetchClassicStats("token-1", "fives")).toEqual({ kind: "ready", data: stats });
    expect(asked(fetched)).toBe("/classic/stats/me?rules=fives");
    expect(fetched.mock.calls[0]?.[1]?.headers).toMatchObject({ authorization: "Bearer token-1" });
  });

  it.each([
    ["more places than games", { ...stats, places: [9, 4, 2, 1] }],
    ["more rated games than games", { ...stats, rated: { games: 15, wins: 1 } }],
    ["a number missing", { ...stats, points: undefined }]
  ])("fails on %s", async (_, body) => {
    answers(200, body);
    expect(await fetchClassicStats("token-1")).toEqual({ kind: "failed" });
  });

  it("fails for an account the server does not know", async () => {
    answers(404, { error: "not_found" });
    expect(await fetchClassicStats("token-1")).toEqual({ kind: "failed" });
  });
});
