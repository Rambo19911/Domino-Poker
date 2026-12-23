import type { ListLook } from "@domino-poker/shared";
import { beforeEach, describe, expect, it } from "vitest";

import type { LeaderboardEntryRecord, RankSnapshotRecord } from "../../src/auth/AuthStore.js";
import {
  LeaderboardService,
  type LeaderboardDataSource
} from "../../src/leaderboard/LeaderboardService.js";
import type { UserStatsRecord } from "../../src/storage/StoragePort.js";
import { publicKeyOf } from "../cup/keys.js";

function record(rank: number, userId: string, wins: number, losses: number): LeaderboardEntryRecord {
  const games = wins + losses;
  return {
    rank,
    userId,
    publicKey: publicKeyOf(userId),
    username: `user-${userId}`,
    avatar: "avatar-01",
    wins,
    losses,
    gamesPlayed: games,
    winRate: games > 0 ? wins / games : 0,
    language: "en",
    updatedAt: 1000
  };
}

/** Kontrolējams `LeaderboardDataSource` (skaita izsaukumus keša testiem). */
class FakeStore implements LeaderboardDataSource {
  records: LeaderboardEntryRecord[] = [];
  stats = new Map<string, UserStatsRecord>();
  leaderboardCalls = 0;
  snapshotCalls = 0;
  /** Test hook: izsaukts katra `getLeaderboard` SĀKUMĀ (race scenāriju injekcijai). */
  onGetLeaderboard: (() => Promise<void> | void) | undefined = undefined;

  async getLeaderboard(limit: number, _minGames: number): Promise<readonly LeaderboardEntryRecord[]> {
    this.leaderboardCalls += 1;
    if (this.onGetLeaderboard) {
      await this.onGetLeaderboard();
    }
    return this.records.slice(0, limit);
  }

  async getRankedSnapshot(_minGames: number): Promise<readonly RankSnapshotRecord[]> {
    this.snapshotCalls += 1;
    return this.records.map((r) => ({ userId: r.userId, rank: r.rank }));
  }

  async getUserRank(userId: string, _minGames: number): Promise<LeaderboardEntryRecord | null> {
    return this.records.find((r) => r.userId === userId) ?? null;
  }

  async getUserStats(userId: string): Promise<UserStatsRecord | undefined> {
    return this.stats.get(userId);
  }
}

describe("LeaderboardService", () => {
  let store: FakeStore;
  let now: number;
  let svc: LeaderboardService;

  beforeEach(() => {
    store = new FakeStore();
    store.records = [
      record(1, "a", 10, 0),
      record(2, "b", 8, 2),
      record(3, "c", 6, 4),
      record(4, "d", 5, 5),
      record(5, "e", 4, 6)
    ];
    now = 1_000_000;
    svc = new LeaderboardService({
      store,
      clock: () => now,
      size: 3,
      minGames: 10,
      refreshMs: 30_000
    });
  });

  it("returns top `size` entries without internal userId, anonymous self, and minGames", async () => {
    const res = await svc.getResponse(null, 100);
    expect(res.entries.map((e) => e.rank)).toEqual([1, 2, 3]);
    expect(res.entries[0]).not.toHaveProperty("userId");
    expect(res.entries[0]).toMatchObject({ rank: 1, publicKey: publicKeyOf("a"), username: "user-a", wins: 10, losses: 0 });
    expect(res.me).toEqual({ status: "anonymous" });
    expect(res.minGames).toBe(10); // top-level threshold for the "?" info + unranked copy
  });

  it("clamps the limit to the configured size", async () => {
    const res = await svc.getResponse(null, 100);
    expect(res.entries).toHaveLength(3); // size = 3, even though limit = 100
  });

  it("reports a ranked viewer inside the top window from cache", async () => {
    const res = await svc.getResponse("b", 3);
    expect(res.me).toEqual({ status: "ranked", entry: expect.objectContaining({ rank: 2, username: "user-b" }) });
  });

  it("reports a ranked viewer OUTSIDE the top window via a dedicated lookup", async () => {
    // 'e' is rank 5 but size = 3, so not in the cached entries.
    const res = await svc.getResponse("e", 3);
    expect(res.entries.map((e) => e.rank)).toEqual([1, 2, 3]);
    expect(res.me).toEqual({ status: "ranked", entry: expect.objectContaining({ rank: 5, username: "user-e" }) });
  });

  it("reports an authenticated but unranked viewer with their game count", async () => {
    store.stats.set("rookie", { userId: "rookie", gamesPlayed: 4, wins: 4, losses: 0, updatedAt: 1 });
    const res = await svc.getResponse("rookie", 3);
    expect(res.me).toEqual({ status: "unranked", gamesPlayed: 4 });
  });

  it("unranked viewer with no stats row reports 0 games", async () => {
    const res = await svc.getResponse("ghost", 3);
    expect(res.me).toEqual({ status: "unranked", gamesPlayed: 0 });
  });

  it("resolves seat badges synchronously from the cache", async () => {
    await svc.getResponse(null, 3); // warm the cache
    expect(svc.getRankBadge("a")).toBe("rank_1"); // rank 1
    expect(svc.getRankBadge("d")).toBe("rank_4"); // rank 4
    expect(svc.getRankBadge("e")).toBe("rank_5"); // rank 5
    expect(svc.getRankBadge("ghost")).toBeNull(); // not ranked
  });

  it("caches within the TTL and rebuilds after it expires", async () => {
    await svc.getResponse(null, 3);
    await svc.getResponse(null, 3);
    expect(store.leaderboardCalls).toBe(1); // second call served from cache

    now += 30_000; // TTL elapsed
    await svc.getResponse(null, 3);
    expect(store.leaderboardCalls).toBe(2);
  });

  it("reflects an account language change immediately after invalidate() (not stale until TTL)", async () => {
    // Warm the cache: account 'a' (rank 1) currently uses "en".
    const initial = await svc.getResponse(null, 3);
    expect(initial.entries[0]).toMatchObject({ username: "user-a", language: "en" });

    // Account 'a' switches language to "lv" (storage now reports "lv").
    store.records = store.records.map((r) => (r.userId === "a" ? { ...r, language: "lv" } : r));

    // Within the TTL WITHOUT invalidate → still the cached "en" (this is the lag bug).
    const stale = await svc.getResponse(null, 3);
    expect(stale.entries[0]).toMatchObject({ language: "en" });

    // invalidate() (called by PATCH /auth/me/language) bumps the generation → next
    // read rebuilds → the language column reflects "lv" immediately, before the TTL.
    svc.invalidate();
    const fresh = await svc.getResponse(null, 3);
    expect(fresh.entries[0]).toMatchObject({ username: "user-a", language: "lv" });
  });

  it("rebuilds once (deduped) after notifyStatsChanged", async () => {
    await svc.getResponse(null, 3);
    expect(store.leaderboardCalls).toBe(1);

    store.records = [record(1, "z", 20, 0), ...store.records.map((r) => record(r.rank + 1, r.userId, r.wins, r.losses))];
    svc.notifyStatsChanged(); // kicks off a background rebuild
    const res = await svc.getResponse(null, 3); // shares the in-flight rebuild

    expect(store.leaderboardCalls).toBe(2); // exactly one extra rebuild, not two
    expect(res.entries[0]).toMatchObject({ username: "user-z" });
  });

  it("does not lose a stats change that arrives DURING an in-flight rebuild", async () => {
    await svc.getResponse(null, 3); // initial build (generation 0)

    // Gate the next rebuild so we can inject a notify while it is awaiting storage.
    let release!: () => void;
    let injected = false;
    store.onGetLeaderboard = () => {
      if (injected) {
        return;
      }
      injected = true;
      // A second stats change lands mid-rebuild; it must NOT be swallowed.
      store.records = [record(1, "late", 30, 0)];
      svc.notifyStatsChanged();
      return new Promise<void>((resolve) => {
        release = resolve;
      });
    };

    store.records = [record(1, "first", 10, 0)];
    svc.notifyStatsChanged(); // starts rebuild A (will be gated)
    await Promise.resolve();
    release(); // let rebuild A finish (with the now-stale "first" data)
    store.onGetLeaderboard = undefined;

    // The mid-rebuild notify bumped the generation, forcing AT LEAST one more rebuild
    // after the gated rebuild A (so >= 3 total: initial + A + forced), and the cache
    // reflects the LATEST data. A buggy boolean `dirty` flag would clear after rebuild
    // A and never rebuild again (stuck at 2 until TTL) — this asserts that did not happen.
    const res = await svc.getResponse(null, 3);
    expect(store.leaderboardCalls).toBeGreaterThanOrEqual(3);
    expect(res.entries[0]).toMatchObject({ username: "user-late" });
  });

  describe("what the players of the list wear", () => {
    const LOOK = { frame: "frame.brushed-steel" };
    let asked: string[][];
    let looks: Map<string, ListLook>;

    beforeEach(() => {
      asked = [];
      looks = new Map([["a", LOOK], ["e", LOOK]]);
      svc = new LeaderboardService({
        store,
        clock: () => now,
        size: 3,
        minGames: 10,
        refreshMs: 30_000,
        listLooks: async (userIds) => {
          asked.push([...userIds]);
          return looks;
        }
      });
    });

    it("is asked for once for the whole list, as it is built, and shown until it is built again", async () => {
      const res = await svc.getResponse("a", 3);
      expect(res.entries.map((entry) => entry.loadout)).toEqual([LOOK, undefined, undefined]);
      expect(res.me).toMatchObject({ status: "ranked", entry: { loadout: LOOK } });
      expect(asked).toEqual([["a", "b", "c"]]);

      looks = new Map();
      expect((await svc.getResponse(null, 3)).entries[0]?.loadout).toEqual(LOOK);
      now += 30_000;
      expect((await svc.getResponse(null, 3)).entries[0]?.loadout).toBeUndefined();
    });

    it("is there for the viewer's own row below the list too", async () => {
      expect((await svc.getResponse("e", 3)).me).toMatchObject({ status: "ranked", entry: { rank: 5, loadout: LOOK } });
      expect(asked).toEqual([["a", "b", "c"], ["e"]]);
    });
  });
});
