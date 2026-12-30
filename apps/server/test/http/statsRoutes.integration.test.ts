import type { AddressInfo } from "node:net";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AuthService } from "../../src/auth/AuthService.js";
import { createAuthHandler } from "../../src/http/authRoutes.js";
import { createStatsHandler } from "../../src/http/statsRoutes.js";
import { createHealthHttpServer } from "../../src/httpServer.js";
import { PlayerStatsService } from "../../src/stats/PlayerStatsService.js";
import type { GameResultRecord } from "../../src/storage/PlayerStatsStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { StoreService } from "../../src/store/StoreService.js";
import { WeeklyTaskService } from "../../src/weekly/WeeklyTaskService.js";
import { WalletService } from "../../src/wallet/WalletService.js";

const ORIGIN = "http://localhost:3000";

describe("Stats HTTP route (integration)", () => {
  let storage: SqliteStorage;
  let server: ReturnType<typeof createHealthHttpServer>;
  let base: string;
  let wallet: WalletService;
  let now: number;
  const clock = () => now;

  beforeEach(async () => {
    now = 1000;
    storage = new SqliteStorage({ filename: ":memory:" });
    const auth = new AuthService({ store: storage, clock });
    wallet = new WalletService({ coins: storage, clock });
    const stats = new PlayerStatsService({ store: storage });
    server = createHealthHttpServer({
      apiHandlers: [
        createStatsHandler({ auth, stats, store: new StoreService(wallet), webOrigins: [ORIGIN], clock, dev: true }),
        createAuthHandler({ auth, wallet, webOrigins: [ORIGIN], clock, dev: true, trustProxy: false })
      ]
    });
    await new Promise<void>((resolve) => server.listen(0, resolve));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterEach(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve()))
    );
    await storage.close();
  });

  async function register(username: string): Promise<{ token: string; id: string }> {
    const res = await fetch(`${base}/auth/register`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password: "secret123", email: `${username.toLowerCase()}@x.co` })
    });
    const body = (await res.json()) as { token: string; user: { id: string } };
    return { token: body.token, id: body.user.id };
  }

  function getStats(token?: string): Promise<Response> {
    return fetch(`${base}/stats`, {
      headers: token ? { authorization: `Bearer ${token}` } : {}
    });
  }

  it("rejects anonymous users (401)", async () => {
    expect((await getStats()).status).toBe(401);
  });

  it("returns zeroed stats for a user with no games", async () => {
    const { token } = await register("Alice");
    const res = await getStats(token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      bidAccuracy: { met: 0, exceeded: 0, missed: 0 },
      spByDifficulty: {
        medium: { p1: 0, p2: 0, p3: 0, p4: 0 },
        hard: { p1: 0, p2: 0, p3: 0, p4: 0 },
        epic: { p1: 0, p2: 0, p3: 0, p4: 0 }
      },
      mpPlacement: { p1: 0, p2: 0, p3: 0, p4: 0 }
    });
  });

  it("composes bid accuracy (sp+mp) and placement distributions per difficulty + mp", async () => {
    const { token, id } = await register("Bob");
    await storage.recordGameResult({
      id: "sp:a", userId: id, mode: "sp", difficulty: "medium",
      placement: 1, roundCount: 7, bidMet: 5, bidExceeded: 1, bidMissed: 1, completedAt: 1
    });
    await storage.recordGameResult({
      id: "sp:b", userId: id, mode: "sp", difficulty: "medium",
      placement: 3, roundCount: 5, bidMet: 3, bidExceeded: 1, bidMissed: 1, completedAt: 2
    });
    await storage.recordGameResult({
      id: "sp:c", userId: id, mode: "sp", difficulty: "hard",
      placement: 1, roundCount: 4, bidMet: 2, bidExceeded: 1, bidMissed: 1, completedAt: 3
    });
    await storage.recordGameResult({
      id: `mp:m:${id}`, userId: id, mode: "mp",
      placement: 2, roundCount: 7, bidMet: 4, bidExceeded: 2, bidMissed: 1, completedAt: 4
    });
    await storage.recordUserMatchOutcome("m", id, "win", 4);

    const res = await getStats(token);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      bidAccuracy: { met: 14, exceeded: 5, missed: 4 }, // 5+3+2+4 / 1+1+1+2 / 1+1+1+1
      spByDifficulty: {
        medium: { p1: 1, p2: 0, p3: 1, p4: 0 }, // 1. + 3. vieta
        hard: { p1: 1, p2: 0, p3: 0, p4: 0 },
        epic: { p1: 0, p2: 0, p3: 0, p4: 0 }
      },
      mpPlacement: { p1: 0, p2: 1, p3: 0, p4: 0 }
    });
  });

  describe("GET /stats/advanced", () => {
    const WEEK = 7 * 24 * 60 * 60 * 1000;
    /** A Wednesday; its week began on Monday the 4th, and the week before that has the turn of the year in it. */
    const WEDNESDAY = Date.UTC(2027, 0, 6, 12);
    const MONDAY = Date.UTC(2027, 0, 4);

    beforeEach(() => {
      now = WEDNESDAY;
    });

    const getAdvanced = (token?: string): Promise<Response> =>
      fetch(`${base}/stats/advanced`, { headers: token ? { authorization: `Bearer ${token}` } : {} });

    async function buy(userId: string, ...items: string[]): Promise<void> {
      for (const item of items) await wallet.purchaseItem(userId, item, 1, "bot_purchase");
    }

    /** One game, in multiplayer a rated one; its rounds are written as bid and `+` for made, `-` for not: `"0+ 2- 2+"`. */
    let count = 0;
    async function played(userId: string, kind: "medium" | "hard" | "epic" | "bosses" | "mp", placement: number, completedAt: number, bids = "1+"): Promise<boolean> {
      const rounds = bids.split(" ").map((round) => ({ bid: Number(round[0]), made: round[1] === "+" }));
      const bidMet = rounds.filter((round) => round.made).length;
      const matchId = `game-${(count += 1)}`;
      if (kind === "mp") await storage.recordUserMatchOutcome(matchId, userId, placement <= 2 ? "win" : "lose", completedAt);
      const game: GameResultRecord = {
        id: `${kind === "mp" ? "mp" : "sp"}:${matchId}:${userId}`, userId, mode: kind === "mp" ? "mp" : "sp", placement, completedAt,
        roundCount: rounds.length, bidMet, bidExceeded: 0, bidMissed: rounds.length - bidMet, rounds,
        ...(kind === "mp" ? { rated: true } : { difficulty: kind === "bosses" ? "epic" : kind }),
        ...(kind === "bosses" ? { variant: "weekly_bosses" } : {})
      };
      return storage.recordGameResult(game);
    }

    it("refuses who is not signed in, and who does not own the lab, whatever else they own", async () => {
      expect((await getAdvanced()).status).toBe(401);

      const { token, id } = await register("Alice");
      await played(id, "medium", 1, WEDNESDAY);
      for (const owned of [[], ["bot.sage.apprentice", "bot.sage.tactician", "bot.sage.the-sage", "bot.sage.match-analyst"], ["bot.supportHuman"]]) {
        await buy(id, ...owned);
        const refused = await getAdvanced(token);
        expect(refused.status).toBe(403);
        expect(await refused.json()).toEqual({ error: "not_owned" });
      }
      expect((await getStats(token)).status, "the free statistics stay free").toBe(200);

      await buy(id, "bot.sage.grandmaster-lab");
      const answer = await getAdvanced(token);
      expect(answer.status).toBe(200);
      expect(answer.headers.get("cache-control")).toBe("no-store");
    });

    it("answers with twelve empty weeks and eight empty bids before the first game", async () => {
      const { token, id } = await register("Alice");
      await buy(id, "bot.sage.grandmaster-lab");
      const none = { games: 0, wins: 0 };
      const bids = Array.from({ length: 8 }, () => ({ played: 0, made: 0 }));
      expect(await (await getAdvanced(token)).json()).toEqual({
        bids: { sp: bids, mp: bids },
        weeks: Array.from({ length: 12 }, (_, i) => ({ start: MONDAY - (11 - i) * WEEK, sp: none, mp: none })),
        bots: { medium: none, hard: none, epic: none, bosses: none }
      });
    });

    it("counts every bid, both modes apart, as counted by hand", async () => {
      const { token, id } = await register("Alice");
      await buy(id, "bot.sage.grandmaster-lab");
      await played(id, "medium", 1, WEDNESDAY, "0+ 1+ 2- 3+ 4- 5+ 6- 7+");
      await played(id, "hard", 3, WEDNESDAY, "0+ 0- 7- 2+");
      await played(id, "mp", 1, WEDNESDAY, "0- 1+ 1+ 6+");
      const { bids } = (await (await getAdvanced(token)).json()) as { bids: Record<"sp" | "mp", { played: number; made: number }[]> };
      const written = (rows: { played: number; made: number }[]): string => rows.map((row) => `${row.made}/${row.played}`).join(" ");
      expect(written(bids.sp)).toBe("2/3 1/1 1/2 1/1 0/1 1/1 0/1 1/2");
      expect(written(bids.mp)).toBe("0/1 2/2 0/0 0/0 0/0 0/0 1/1 0/0");
    });

    it("puts each game in its week, from Monday 00:00 UTC, over the turn of the year", async () => {
      const { token, id } = await register("Alice");
      await buy(id, "bot.sage.grandmaster-lab");
      await played(id, "medium", 1, MONDAY); // the first moment of this week
      await played(id, "medium", 4, WEDNESDAY);
      await played(id, "mp", 2, MONDAY - 1); // Sunday 3 January, the last moment of the week before
      await played(id, "hard", 3, Date.UTC(2026, 11, 31, 23, 59)); // the same week, the other side of midnight
      await played(id, "hard", 2, Date.UTC(2027, 0, 1));
      await played(id, "epic", 1, MONDAY - 11 * WEEK); // the first moment of the oldest week
      await played(id, "epic", 1, MONDAY - 11 * WEEK - 1); // Sunday before it: too old for the line

      const { weeks, bots } = (await (await getAdvanced(token)).json()) as {
        weeks: { start: number; sp: unknown; mp: unknown }[];
        bots: Record<string, unknown>;
      };
      expect(weeks.map((week) => new Date(week.start).toISOString().slice(0, 10))).toEqual([
        "2026-10-19", "2026-10-26", "2026-11-02", "2026-11-09", "2026-11-16", "2026-11-23",
        "2026-11-30", "2026-12-07", "2026-12-14", "2026-12-21", "2026-12-28", "2027-01-04"
      ]);
      const none = { games: 0, wins: 0 };
      expect(weeks[11]).toEqual({ start: MONDAY, sp: { games: 2, wins: 1 }, mp: none });
      expect(weeks[10]).toEqual({ start: MONDAY - WEEK, sp: { games: 2, wins: 1 }, mp: { games: 1, wins: 1 } });
      expect(weeks[0]).toMatchObject({ sp: { games: 1, wins: 1 }, mp: none });
      for (const week of weeks.slice(1, 10)) expect(week).toMatchObject({ sp: none, mp: none });
      // The bots are met over all time, not only in these weeks.
      expect(bots.epic).toEqual({ games: 2, wins: 2 });
    });

    it("begins its week when the weekly tasks do", async () => {
      const { token, id } = await register("Alice");
      await buy(id, "bot.sage.grandmaster-lab");
      const weekly = new WeeklyTaskService({ stats: storage, wallet, clock });
      for (const at of [MONDAY - 1, MONDAY, WEDNESDAY, Date.UTC(2026, 11, 31, 23, 59)]) {
        now = at;
        const { weeks } = (await (await getAdvanced(token)).json()) as { weeks: { start: number }[] };
        const { secondsUntilReset } = await weekly.getState(id, at);
        expect(weeks[11]!.start + WEEK).toBe(1000 * Math.floor(at / 1000 + secondsUntilReset));
      }
    });

    it("takes first and second place for a win, keeps the bosses apart from Epic, and agrees with the free statistics", async () => {
      const { token, id } = await register("Alice");
      await buy(id, "bot.sage.grandmaster-lab");
      for (const placement of [1, 2, 3, 4]) await played(id, "medium", placement, WEDNESDAY);
      for (const placement of [1, 3, 3]) await played(id, "hard", placement, WEDNESDAY - 5 * WEEK);
      for (const placement of [2, 4]) await played(id, "epic", placement, WEDNESDAY);
      for (const placement of [1, 1, 4]) await played(id, "bosses", placement, WEDNESDAY - 30 * WEEK);
      await played(id, "mp", 2, WEDNESDAY);

      const { bots } = (await (await getAdvanced(token)).json()) as { bots: Record<"medium" | "hard" | "epic" | "bosses", { games: number; wins: number }> };
      expect(bots).toEqual({
        medium: { games: 4, wins: 2 },
        hard: { games: 3, wins: 1 },
        epic: { games: 2, wins: 1 },
        bosses: { games: 3, wins: 2 }
      });
      const free = (await (await getStats(token)).json()) as { spByDifficulty: Record<string, Record<"p1" | "p2" | "p3" | "p4", number>> };
      const { p1, p2, p3, p4 } = free.spByDifficulty.epic!;
      expect({ games: p1 + p2 + p3 + p4, wins: p1 + p2 }).toEqual({ games: bots.epic.games + bots.bosses.games, wins: bots.epic.wins + bots.bosses.wins });
    });

    it("tells nobody of another player's games, and forgets a deleted account's", async () => {
      const alice = await register("Alice");
      const bob = await register("Bobby");
      await buy(alice.id, "bot.sage.grandmaster-lab");
      await buy(bob.id, "bot.sage.grandmaster-lab");
      const empty = await (await getAdvanced(alice.token)).json();
      await played(bob.id, "bosses", 1, WEDNESDAY, "3+ 3+");
      await played(bob.id, "mp", 1, WEDNESDAY, "3+ 3+");
      expect(await (await getAdvanced(alice.token)).json()).toEqual(empty);
      expect(await (await getAdvanced(bob.token)).json()).not.toEqual(empty);

      await storage.hardDeleteUser(bob.id);
      expect((await getAdvanced(bob.token)).status).toBe(401);
      expect(await storage.getBidStats(bob.id)).toEqual([]);
      expect(await storage.getResultsByWeek(bob.id, MONDAY)).toEqual([]);
    });

    it("limits how often it is asked, apart from the free statistics", async () => {
      const { token, id } = await register("Alice");
      await buy(id, "bot.sage.grandmaster-lab");
      for (let i = 0; i < 120; i += 1) expect((await getAdvanced(token)).status).toBe(200);
      expect((await getAdvanced(token)).status).toBe(429);
      expect((await getStats(token)).status).toBe(200);
    });
  });
});
