import { league, type AnalystWeek, type ListLook } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { AnalystWeekService, KEPT_MS } from "../../src/analyst/AnalystWeekService.js";
import { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { VerdictStore, type WeekTotal } from "../../src/storage/VerdictStore.js";
import { createTestSchema, postgresUrl } from "../cup/pgSchema.js";
import { expectNoAccountIds } from "../noAccountIds.js";

const DAY = 86_400_000;
/** 00:00 UTC. */
const MONDAY = Date.UTC(2027, 0, 18);
const [LAST_MONDAY, TUESDAY, WEDNESDAY, NEXT_MONDAY] = [MONDAY - 7 * DAY, MONDAY + DAY, MONDAY + 2 * DAY, MONDAY + 7 * DAY];

type Storage = SqliteStorage | PostgresStorage;
const openSqlite = async () => {
  const storage: Storage = new SqliteStorage({ filename: ":memory:" });
  return { storage, drop: () => storage.close() };
};
const openPostgres = async () => {
  const schema = await createTestSchema("analyst_week");
  const storage: Storage = await PostgresStorage.open(schema.url);
  return {
    storage,
    drop: async () => {
      await storage.close();
      await schema.drop();
    }
  };
};

describe.each([
  { name: "SQLite", open: openSqlite, available: true },
  { name: "PostgreSQL", open: openPostgres, available: postgresUrl !== undefined && postgresUrl !== "" }
])("the week's ranking, on $name", ({ open, available }) => {
  describe.runIf(available)("of a server", () => {
    let storage: Storage;
    let drop: () => Promise<void>;
    let now: number;
    let isOn: boolean;
    let ids: string[];
    /** Which weeks were read, and what happens as one is. */
    let read: string[];
    let onRead: () => Promise<void>;
    let looks: Map<string, ListLook>;
    let ranking: AnalystWeekService;

    beforeEach(async () => {
      [now, isOn, ids, read, onRead, looks] = [WEDNESDAY, true, [], [], async () => undefined, new Map()];
      ({ storage, drop } = await open());
      const verdicts = new VerdictStore(storage);
      const store = {
        weekTotals: async (week: string): Promise<readonly WeekTotal[]> => {
          read.push(week);
          await onRead();
          return verdicts.weekTotals(week);
        }
      };
      ranking = new AnalystWeekService({ store, db: storage, listLooks: async () => looks, size: 4, isOn: () => isOn, clock: () => now });
    });
    afterEach(() => drop());

    /** The Analyst has looked over a game of theirs. `each`: points lost a round. */
    const judged = async (name: string, rounds: number, each: number, at = MONDAY): Promise<void> => {
      const userId = idOf(name);
      if (!ids.includes(userId)) {
        await storage.createUser({ id: userId, username: name, usernameNorm: name, passwordHash: "h", avatar: "avatar-01", createdAt: 1, updatedAt: 1 });
        ids.push(userId);
      }
      await new VerdictStore(storage).saveVerdict({ matchId: `m-${at}-${name}-${rounds}`, userId, finishedAt: at, leagueDay: null }, 1, { rounds, lost: rounds * each, findings: {} }, at);
    };
    const idOf = (name: string): string => `account-of-${name}`;
    const names = ({ top }: AnalystWeek): string[] => top.map(({ username }) => username);

    it("a guest reads who loses fewest points a round, and is told no account", async () => {
      for (const [name, rounds, each] of [["short", 35, 5], ["long", 100, 5.6], ["poor", 65, 13]] as const) await judged(name, rounds, each);
      looks.set(idOf("long"), { frame: "frame.gold-casino" } as ListLook);
      const week = await ranking.week(undefined, undefined);
      const mean = (175 + 560 + 845) / 200;
      expect(week).toEqual({
        shown: "this",
        week: "20270118",
        endsAt: NEXT_MONDAY,
        serverNow: WEDNESDAY,
        isFinal: false,
        isPaused: false,
        leastRounds: 35,
        top: [
          { place: 1, publicKey: expect.any(String), username: "long", avatar: "avatar-01", loadout: { frame: "frame.gold-casino" }, rounds: 100, score: (560 + 20 * mean) / 120 },
          { place: 2, publicKey: expect.any(String), username: "short", avatar: "avatar-01", rounds: 35, score: (175 + 20 * mean) / 55 },
          { place: 3, publicKey: expect.any(String), username: "poor", avatar: "avatar-01", rounds: 65, score: (845 + 20 * mean) / 85 }
        ],
        winners: [],
        me: null
      });
    });

    it("no answer holds an account's id, whoever asks", async () => {
      for (const [nth, name] of ["a", "b", "c", "d", "e"].entries()) for (const at of [LAST_MONDAY, MONDAY]) await judged(name, 40, nth, at);
      const sent = [];
      for (const who of [undefined, ...ids]) for (const asked of [undefined, "this", "last"] as const) sent.push({ what: `${asked} to ${who}`, text: JSON.stringify(await ranking.week(who, asked)) });
      expectNoAccountIds(sent, ids);
    });

    it("tells who has 34 rounds how many they have, and gives them their place with the 35th", async () => {
      await judged("ann", 34, 1);
      expect(await ranking.week(idOf("ann"), "this")).toMatchObject({ top: [], me: { status: "short", rounds: 34 } });
      expect((await ranking.week("nobody-was-judged", "this")).me).toEqual({ status: "short", rounds: 0 });
      await judged("ann", 1, 1);
      now += KEPT_MS;
      const { top, me } = await ranking.week(idOf("ann"), "this");
      expect(me).toEqual({ status: "listed", row: top[0] });
      expect(me).toMatchObject({ row: { place: 1, rounds: 35 } });
    });

    it("gives who stands below the list their own row, and makes nothing anew for it", async () => {
      for (const [nth, name] of ["a", "b", "c", "d", "e", "f"].entries()) await judged(name, 40, nth);
      looks.set(idOf("f"), { title: "title.night-owl" } as ListLook);
      const week = await ranking.week(idOf("f"), "this");
      expect(names(week)).toEqual(["a", "b", "c", "d"]);
      expect(week.me).toMatchObject({ status: "listed", row: { place: 6, username: "f", rounds: 40, avatar: "avatar-01", loadout: { title: "title.night-owl" } } });
      const reads = read.length;
      expect((await ranking.week(idOf("e"), "this")).me).toMatchObject({ status: "listed", row: { place: 5, username: "e" } });
      expect(read).toHaveLength(reads);
    });

    it("is read once a minute, however many ask, and again after a failure", async () => {
      await judged("ann", 40, 5);
      onRead = async () => Promise.reject(new Error("no database"));
      await expect(ranking.week(undefined, "this")).rejects.toThrow("no database");
      onRead = async () => undefined;
      read = [];
      await Promise.all([undefined, idOf("ann"), undefined].map((who) => ranking.week(who, undefined)));
      const once = [...read];
      expect(new Set(once).size).toBe(once.length);

      await judged("bob", 40, 4);
      now += KEPT_MS - 1;
      expect(names(await ranking.week(undefined, "this"))).toEqual(["ann"]);
      expect(read).toEqual(once);
      now += 1;
      expect(names(await ranking.week(undefined, "this"))).toEqual(["bob", "ann"]);
    });

    it("opens on last week until three of this week have their rounds", async () => {
      await judged("old", 40, 5, LAST_MONDAY);
      await judged("a", 40, 5);
      await judged("b", 40, 6);
      await judged("c", 34, 6);
      expect(await ranking.week(undefined, undefined)).toMatchObject({ shown: "last", week: "20270111", endsAt: MONDAY });
      expect(names(await ranking.week(undefined, "this"))).toEqual(["a", "b"]);
      await judged("c", 1, 6);
      now += KEPT_MS;
      expect(await ranking.week(undefined, undefined)).toMatchObject({ shown: "this", week: "20270118" });
      expect(names(await ranking.week(undefined, "last"))).toEqual(["old"]);
    });

    it("opens on this week when last week has nobody", async () => {
      await judged("few", 34, 5, LAST_MONDAY);
      expect(await ranking.week(undefined, undefined)).toMatchObject({ shown: "this", top: [] });
    });

    it("calls last week final from Tuesday, also when it was read a moment before, and has its first three then", async () => {
      for (const [nth, name] of ["a", "b", "c", "d"].entries()) await judged(name, 40, nth, LAST_MONDAY);
      now = TUESDAY - 1;
      expect(await ranking.week(undefined, "last")).toMatchObject({ isFinal: false, winners: [] });
      // The last game of Sunday's league is looked over in the last moment of Monday.
      await judged("late", 40, 0, LAST_MONDAY + 6 * DAY);
      now = TUESDAY;
      const last = await ranking.week(undefined, "last");
      expect(last.isFinal).toBe(true);
      expect(names(last)).toEqual(expect.arrayContaining(["late"]));
      expect(last.winners).toEqual(last.top.slice(0, 3));
      expect(last.winners).toHaveLength(3);
      expect(await ranking.week(undefined, "this")).toMatchObject({ isFinal: false, top: [], winners: last.winners });
    });

    it("begins a new week on Monday 00:00 UTC, not a minute later", async () => {
      await judged("ann", 40, 5);
      now = NEXT_MONDAY - 1;
      expect(names(await ranking.week(undefined, "this"))).toEqual(["ann"]);
      now = NEXT_MONDAY;
      expect(await ranking.week(undefined, "this")).toMatchObject({ week: league.weekOf(NEXT_MONDAY), top: [], endsAt: NEXT_MONDAY + 7 * DAY });
      expect(names(await ranking.week(undefined, "last"))).toEqual(["ann"]);
    });

    it("measures a week with few rounds by the one before it, last week too", async () => {
      await judged("old", 200, 4, LAST_MONDAY - 7 * DAY);
      await judged("mid", 50, 6, LAST_MONDAY);
      await judged("new", 50, 9);
      expect((await ranking.week(undefined, "last")).top).toMatchObject([{ score: (300 + 20 * 4) / 70 }]);
      // Last week had few as well.
      expect((await ranking.week(undefined, "this")).top).toMatchObject([{ score: (450 + 20 * 8) / 70 }]);
    });

    it("measures this week by the last one, when that had rounds enough", async () => {
      await judged("mid", 200, 6, LAST_MONDAY);
      await judged("new", 50, 9);
      expect((await ranking.week(undefined, "this")).top).toMatchObject([{ score: (450 + 20 * 6) / 70 }]);
    });

    it("says when nothing new comes for the switch is off, and still answers; a final week has nothing to wait for", async () => {
      await judged("ann", 40, 5);
      await judged("ann", 40, 5, LAST_MONDAY);
      isOn = false;
      expect(await ranking.week(undefined, "this")).toMatchObject({ isPaused: true, top: [{ username: "ann" }] });
      expect((await ranking.week(undefined, "last")).isPaused).toBe(false);
      isOn = true;
      expect((await ranking.week(undefined, "this")).isPaused).toBe(false);
    });

    it("an account that is deleted leaves the table, and one that goes as the table is made breaks nothing", async () => {
      await judged("ann", 40, 5);
      await judged("bob", 40, 6);
      let deleted = false;
      const verdicts = new VerdictStore(storage);
      const racing = new AnalystWeekService({
        store: {
          weekTotals: async (week) => {
            const totals = await verdicts.weekTotals(week);
            if (!deleted && totals.length > 0) deleted = await deleteUser(idOf("ann"));
            return totals;
          }
        },
        db: storage,
        size: 4,
        isOn: () => true,
        clock: () => now
      });
      expect(await racing.week(idOf("ann"), "this")).toMatchObject({ top: [{ username: "bob" }], me: null });
      now += KEPT_MS;
      expect((await racing.week(undefined, "this")).top).toMatchObject([{ username: "bob", place: 1 }]);
    });
    const deleteUser = async (userId: string): Promise<boolean> => {
      await storage.runScript(
        (function* () {
          yield { sql: "DELETE FROM users WHERE id = @1", values: [userId] };
        })(),
        () => true
      );
      return true;
    };
  });
});
