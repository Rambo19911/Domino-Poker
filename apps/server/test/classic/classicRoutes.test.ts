import type { AddressInfo } from "node:net";

import type { Rules } from "@domino-poker/core/classic";
import { classic } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createClassicHandler } from "../../src/classic/classicRoutes.js";
import type { ClassicStandings } from "../../src/classic/classicStandings.js";
import { createHealthHttpServer, type ApiHandler } from "../../src/httpServer.js";
import { publicKeyOf } from "../cup/keys.js";
import type { AuthService, SelfUser } from "../../src/auth/AuthService.js";

/**
 * GET /classic/leaderboard and GET /classic/stats/me through the real
 * handler on a real HTTP server; the rows come from a store in memory (the
 * PostgreSQL reads are classicStandings.integration.test.ts).
 */

const ORIGIN = "http://localhost:3000";

const ANN: classic.ClassicLeaderboardEntry = { rank: 1, publicKey: publicKeyOf("u-ann"), displayName: "Ann", avatar: "avatar-02", games: 12, wins: 6, winRate: 0.5 };
const ANN_STATS: classic.ClassicStats = { games: 14, wins: 6, winRate: 6 / 14, points: 700, roundsWon: 20, places: [6, 4, 2, 1], rated: { games: 12, wins: 6 } };

/** A token is `token-of-<id>`. */
const AS_ANN = { authorization: "Bearer token-of-u-ann" };
const auth: Pick<AuthService, "resolveToken"> = {
  resolveToken: async (token) => (token.startsWith("token-of-") ? ({ id: token.slice("token-of-".length) } as SelfUser) : undefined)
};

/** A store in memory that remembers what it was asked. */
class MemoryStandings implements ClassicStandings {
  readonly limits: number[] = [];
  readonly asked: string[] = [];
  /** The game each read was for. */
  readonly rules: string[] = [];
  failure: Error | undefined;

  async leaderboard(limit: number, rules: Rules): Promise<readonly classic.ClassicLeaderboardEntry[]> {
    this.limits.push(limit);
    this.rules.push(rules);
    if (this.failure) throw this.failure;
    return [ANN];
  }

  async stats(userId: string, rules: Rules): Promise<classic.ClassicStats | undefined> {
    this.asked.push(userId);
    this.rules.push(rules);
    if (this.failure) throw this.failure;
    return userId === "u-ann" ? ANN_STATS : undefined;
  }
}

describe("Classic HTTP routes", () => {
  let standings: MemoryStandings;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;

  async function listen(reads = 50, trustProxy = false, after: readonly ApiHandler[] = []): Promise<void> {
    server = createHealthHttpServer({
      apiHandlers: [createClassicHandler({ auth, standings, webOrigins: [ORIGIN], clock: () => 1_000, dev: false, trustProxy, limits: { reads } }), ...after]
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  beforeEach(() => {
    standings = new MemoryStandings();
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
  });

  async function get(path: string, headers: Record<string, string> = {}): Promise<{ status: number; body: unknown; headers: Headers }> {
    const response = await fetch(`${base}${path}`, { headers });
    const text = await response.text();
    return { status: response.status, body: text ? (JSON.parse(text) as unknown) : undefined, headers: response.headers };
  }

  describe("GET /classic/leaderboard", () => {
    it("answers the leaderboard to anyone, uncached, in the shape the client parses", async () => {
      await listen();
      const answer = await get("/classic/leaderboard", { origin: ORIGIN });

      expect(answer.status).toBe(200);
      expect(classic.classicLeaderboardSchema.parse(answer.body)).toEqual([ANN]);
      expect(answer.headers.get("content-type")).toBe("application/json; charset=utf-8");
      expect(answer.headers.get("cache-control")).toBe("no-store");
      expect(answer.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    });

    it("without limit asks for the most rows; with one, for that many", async () => {
      await listen();
      await get("/classic/leaderboard");
      await get("/classic/leaderboard?limit=1");
      await get(`/classic/leaderboard?limit=${classic.CLASSIC_LEADERBOARD_MAX}`);

      expect(standings.limits).toEqual([classic.CLASSIC_LEADERBOARD_MAX, 1, classic.CLASSIC_LEADERBOARD_MAX]);
    });

    it.each(["0", "-1", "1.5", "abc", "", " 5", "1e1", String(classic.CLASSIC_LEADERBOARD_MAX + 1)])("limit=%j is refused with 400, and nothing is read", async (limit) => {
      await listen();
      const answer = await get(`/classic/leaderboard?limit=${encodeURIComponent(limit)}`);

      expect(answer).toMatchObject({ status: 400, body: { error: "invalid_input" } });
      expect(standings.limits).toEqual([]);
    });
  });

  describe("GET /classic/stats/me", () => {
    it("answers the signed-in account's own statistics, uncached, in the shape the client parses", async () => {
      await listen();
      const answer = await get("/classic/stats/me", AS_ANN);

      expect(answer.status).toBe(200);
      expect(classic.classicStatsSchema.parse(answer.body)).toEqual(ANN_STATS);
      expect(answer.headers.get("cache-control")).toBe("no-store");
      expect(standings.asked).toEqual(["u-ann"]);
    });

    it.each([
      ["without a sign-in", {}],
      ["with one that is not known", { authorization: "Bearer nobody" }]
    ])("%s it is 401, and nothing is read", async (_name, headers) => {
      await listen();
      expect(await get("/classic/stats/me", headers)).toMatchObject({ status: 401, body: { error: "unauthorized" } });
      expect(standings.asked).toEqual([]);
    });

    it("an account that is gone since is 404", async () => {
      await listen();
      expect(await get("/classic/stats/me", { authorization: "Bearer token-of-u-nobody" })).toMatchObject({ status: 404, body: { error: "not_found" } });
      expect(standings.asked).toEqual(["u-nobody"]);
    });

    it.each(["u-ben", publicKeyOf("u-ben"), "u-ann", publicKeyOf("u-ann"), "%E0%A4%A"])("nobody's statistics are at an address with an id or a key (%s): 404, and nothing is read", async (whose) => {
      await listen();
      expect(await get(`/classic/stats/${whose}`, AS_ANN)).toMatchObject({ status: 404, body: { error: "not_found" } });
      expect(standings.asked).toEqual([]);
    });
  });

  describe("?rules=", () => {
    it("says which game is read, and without it that is Classic", async () => {
      await listen();
      for (const path of ["/classic/leaderboard", "/classic/stats/me"]) {
        for (const query of ["", "?rules=classic", "?rules=fives"]) expect((await get(`${path}${query}`, AS_ANN)).status).toBe(200);
      }
      await get("/classic/leaderboard?limit=7&rules=fives");

      expect(standings.rules).toEqual(["classic", "classic", "fives", "classic", "classic", "fives", "fives"]);
      expect(standings.limits.at(-1)).toBe(7);
    });

    it.each(["", "poker", "Fives", "fives ", "toString"])("%j is no game: refused with 400, and nothing is read", async (rules) => {
      await listen();
      for (const path of ["/classic/leaderboard", "/classic/stats/me"]) {
        expect(await get(`${path}?rules=${encodeURIComponent(rules)}`, AS_ANN)).toMatchObject({ status: 400, body: { error: "invalid_input" } });
      }
      expect(await get(`/classic/stats/me?rules=${encodeURIComponent(rules)}`)).toMatchObject({ status: 401, body: { error: "unauthorized" } });

      expect(standings.rules).toEqual([]);
    });
  });

  it.each(["/classic/stats/", "/classic/stats/a/b", "/classic/rooms", "/classic/", "/classic/leaderboard/x"])("%s is not a route: 404, and nothing is read", async (path) => {
    await listen();
    expect(await get(path)).toMatchObject({ status: 404, body: { error: "not_found" } });
    expect(standings.asked).toEqual([]);
    expect(standings.limits).toEqual([]);
  });

  it("only GET reads: another method is 404; a preflight from the web origin is allowed", async () => {
    await listen();
    const preflight = await fetch(`${base}/classic/leaderboard`, { method: "OPTIONS", headers: { origin: ORIGIN } });
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      expect((await fetch(`${base}/classic/leaderboard`, { method })).status, method).toBe(404);
      expect((await fetch(`${base}/classic/stats/me`, { method, headers: AS_ANN })).status, method).toBe(404);
    }

    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe(ORIGIN);
    expect(standings.limits).toEqual([]);
    expect(standings.asked).toEqual([]);
  });

  it("answers every /classic/ request itself, so no later handler sees one, and claims nothing else", async () => {
    const seen: string[] = [];
    const later: ApiHandler = async (request, response) => {
      seen.push(`${request.method} ${request.url}`);
      response.writeHead(418);
      response.end();
      return true;
    };
    await listen(2, false, [later]);
    await fetch(`${base}/classic/leaderboard`, { method: "OPTIONS" });
    await fetch(`${base}/classic/leaderboard`, { method: "POST" });
    await get("/classic/leaderboard");
    await get("/classic/stats/me", AS_ANN);
    expect((await get("/classic/leaderboard")).status).toBe(429);

    expect(seen).toEqual([]);
    expect((await get("/classicx/leaderboard")).status).toBe(418);
    expect((await get("/classic")).status).toBe(418);
    expect(seen).toEqual(["GET /classicx/leaderboard", "GET /classic"]);
  });

  it("another site is not given CORS access", async () => {
    await listen();
    const answer = await get("/classic/leaderboard", { origin: "https://elsewhere.example" });
    expect(answer.status).toBe(200);
    expect(answer.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("does not claim paths outside /classic/", async () => {
    await listen();
    expect((await get("/classicx/leaderboard")).status).toBe(404);
    expect((await get("/cup/current")).status).toBe(404);
    expect(standings.limits).toEqual([]);
  });

  it("reads are limited per address, both routes together: past the limit 429, and the store is not asked", async () => {
    await listen(3, true);
    const from = (ip: string) => ({ "x-forwarded-for": ip, ...AS_ANN });
    await get("/classic/leaderboard", from("10.0.0.1"));
    await get("/classic/stats/me", from("10.0.0.1"));
    await get("/classic/leaderboard?limit=0", from("10.0.0.1"));

    expect(await get("/classic/stats/me", from("10.0.0.1"))).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    expect((await get("/classic/leaderboard", from("10.0.0.2"))).status).toBe(200);
    expect(standings.asked).toEqual(["u-ann"]);
    expect(standings.limits).toEqual([classic.CLASSIC_LEADERBOARD_MAX, classic.CLASSIC_LEADERBOARD_MAX]);
  });

  it("a failed read is 500, and the log names the kind of failure, never what it said", async () => {
    await listen();
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    standings.failure = Object.assign(new Error('duplicate key value (user_id)=("u-ann")'), { code: "23505" });
    try {
      expect(await get("/classic/leaderboard")).toMatchObject({ status: 500, body: { error: "internal_error" } });
      expect(await get("/classic/stats/me", AS_ANN)).toMatchObject({ status: 500, body: { error: "internal_error" } });
      expect(logged.mock.calls.map((call) => call.join(" "))).toEqual(["[classic] route failed: Error 23505", "[classic] route failed: Error 23505"]);
    } finally {
      logged.mockRestore();
    }
  });

  it("by default allows MP's leaderboard rate: 100 reads in 15 minutes", async () => {
    let now = 1_000;
    server = createHealthHttpServer({ apiHandlers: [createClassicHandler({ auth, standings, webOrigins: [], clock: () => now, dev: false, trustProxy: false })] });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    for (let read = 0; read < 100; read += 1) expect((await get("/classic/leaderboard")).status).toBe(200);
    expect((await get("/classic/leaderboard")).status).toBe(429);
    now += 15 * 60_000 - 1;
    expect((await get("/classic/leaderboard")).status).toBe(429);
    now += 1;
    expect((await get("/classic/leaderboard")).status).toBe(200);
  });
});
