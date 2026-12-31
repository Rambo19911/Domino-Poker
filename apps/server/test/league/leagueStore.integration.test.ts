import { league, publicAvatarKey } from "@domino-poker/shared";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import type { RunStart } from "../../src/league/LeagueStore.js";
import { PostgresLeagueStore } from "../../src/league/PostgresLeagueStore.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { DyingPool } from "../dyingPool.js";
import { dayName, LeagueWorld, on, overheard, WEEK } from "./leagueWorld.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

/** The store of the league against real PostgreSQL, with two servers on one database. */

const { base, groupSize, serverBotBase } = league.LEAGUE_CONFIG;
const NEXT_WEEK = "20270118";
const many = (count: number, name = "p"): string[] => Array.from({ length: count }, (_, n) => `${name}${String(n + 1).padStart(2, "0")}`);
/** Nothing that ran at once may have been ended because two waited for each other. */
const reasons = (answers: readonly PromiseSettledResult<unknown>[]): string => answers.map((answer) => (answer.status === "rejected" ? String(answer.reason) : "")).join(" ");

let world: LeagueWorld;
let store: PostgresLeagueStore;
let other: PostgresLeagueStore;

describeIfPostgres("the store of the league (real PostgreSQL)", () => {
  beforeAll(async () => {
    world = await LeagueWorld.open();
    [store, other] = world.stores;
  });
  afterAll(() => world.close());
  beforeEach(() => world.clear());

  describeIfPostgres("a place in the week", () => {
    it("without any week the first opening makes this one, and levels 1 to 5 share its one group", async () => {
      await world.accounts(["new"]);
      await world.players({ two: 2, three: 3, four: 4, five: 5 });
      const places = [];
      for (const id of ["new", "two", "three", "four", "five"]) places.push(await world.placeOf(id, on(2)));

      expect(places.map(({ level }) => level)).toEqual([1, 2, 3, 4, 5]);
      expect(new Set(places.map(({ groupId }) => groupId)).size).toBe(1);
      expect(await world.rows("SELECT week, state, absent_fall FROM league_weeks")).toEqual([{ week: WEEK, state: "open", absent_fall: 1 }]);
      const [group] = await world.rows("SELECT id, week, seed FROM league_groups");
      expect(group).toEqual({ id: places[0]!.groupId, week: WEEK, seed: expect.stringMatching(/^[0-9a-f]{64}$/u) });
      expect(await world.rows("SELECT user_id, level, best_level, away FROM league_players WHERE user_id = 'new'")).toEqual([{ user_id: "new", level: 1, best_level: 1, away: 0 }]);
    });

    it("26 people who come at once through two servers, each of them twice, have one place each, and no group has more than 25", async () => {
      const people = many(groupSize + 1);
      await world.accounts(people);

      const joined = await Promise.all(people.flatMap((id) => [store.join(id, on(0)), other.join(id, on(0))]));

      for (const [n] of people.entries()) expect(joined[2 * n]).toEqual(joined[2 * n + 1]);
      expect(await world.rows("SELECT COUNT(*)::int AS people FROM league_entries GROUP BY group_id ORDER BY 1")).toEqual([{ people: 1 }, { people: groupSize }]);
      expect(await world.rows("SELECT nr FROM league_groups ORDER BY nr")).toEqual([{ nr: 0 }, { nr: 1 }]);
      expect(await world.rows("SELECT COUNT(DISTINCT seed)::int AS seeds FROM league_groups")).toEqual([{ seeds: 2 }]);
    });

    it("the levels go by the bands the week was made with", async () => {
      await world.players({ low: 1, high: 9, top: 10 });
      await world.rows(`INSERT INTO league_weeks (week, state, bands) VALUES ('${WEEK}', 'open', $1)`, [JSON.stringify([{ from: 1, to: 8, expected: 0 }, { from: 9, to: 10, expected: 60 }])]);
      for (const id of ["low", "high", "top"]) await world.placeOf(id, on(0));
      expect(await world.rows("SELECT e.user_id, g.band FROM league_entries e JOIN league_groups g ON g.id = e.group_id ORDER BY 1")).toEqual([
        { user_id: "high", band: 1 },
        { user_id: "low", band: 0 },
        { user_id: "top", band: 1 }
      ]);
    });

    it("nobody comes into a week before the one that is over is closed, and nothing is written for who tries", async () => {
      await world.accounts(["ann", "bob"]);
      const { groupId } = await world.placeOf("ann", on(6));

      expect([await store.join("bob", on(7)), await store.join("ann", on(7))]).toEqual([{ status: "counting" }, { status: "counting" }]);
      expect(await world.rows("SELECT user_id FROM league_players")).toEqual([{ user_id: "ann" }]);
      expect(await world.rows("SELECT week FROM league_weeks")).toEqual([{ week: WEEK }]);

      expect(await store.closeWeek(on(7))).toEqual({ status: "closed", week: WEEK });
      expect((await world.placeOf("ann", on(7))).groupId).not.toBe(groupId);
      expect(await store.join("bob", on(6))).toEqual({ status: "counting" });
    });

    it("an account that is deleted has no place", async () => {
      expect(await store.join("nobody", on(0))).toEqual({ status: "gone" });
      expect(await world.rows("SELECT 1 FROM league_players")).toEqual([]);
    });

    it("who comes in while the account is being deleted waits, and is told that it is gone", async () => {
      await world.players({ ann: 3 });
      const isWaiting = async (): Promise<boolean> => {
        // Inside of a transaction the view stays as it was first seen.
        await world.rows("SELECT pg_stat_clear_snapshot()");
        return (await world.rows("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FROM users%'")).length > 0;
      };
      await world.rows("BEGIN");
      let joining;
      try {
        await world.rows("DELETE FROM users WHERE id = 'ann'");
        joining = store.join("ann", on(0));
        await expect.poll(isWaiting, { timeout: 20_000 }).toBe(true);
      } finally {
        await world.rows("COMMIT");
      }
      expect(await joining).toEqual({ status: "gone" });
    });

    it("whoever comes in as the account is deleted leaves nothing behind", async () => {
      for (let round = 0; round < 10; round += 1) {
        await world.accounts(["ann"]);
        const answers = await Promise.allSettled([world.start("ann", 0), world.storage.hardDeleteUser("ann"), world.start("ann", 0, other)]);
        expect(answers[1]).toEqual({ status: "fulfilled", value: "deleted" });
        expect(reasons(answers)).not.toContain("deadlock");
        expect(await world.rows("SELECT user_id FROM league_players UNION ALL SELECT user_id FROM league_entries UNION ALL SELECT user_id FROM league_runs")).toEqual([]);
      }
    });
  });

  describeIfPostgres("the game of a day", () => {
    const run = async (userId = "ann", more: Partial<RunStart> = {}): Promise<RunStart> => {
      const { groupId } = await world.placeOf(userId, on(0));
      await store.openDay(groupId, dayName(0));
      return { userId, day: dayName(0), groupId, lightning: true, eye: false, startedAt: on(0), ...more };
    };

    beforeEach(() => world.accounts(["ann", "bob"]));

    it("is dealt from the seed of the group, once for all of it and through whichever server", async () => {
      const { groupId } = await world.placeOf("ann", on(0));
      const [first, second] = await Promise.all([store.openDay(groupId, dayName(0)), other.openDay(groupId, dayName(0))]);
      const seed = Buffer.from(String((await world.rows("SELECT seed FROM league_groups"))[0]!.seed), "hex");

      expect(first).toEqual({ groupId, day: dayName(0), seed: league.daySeed(seed, dayName(0)), dealers: league.dayDealers(seed, dayName(0)) });
      expect(second).toEqual(first);
      expect((await store.openDay(groupId, dayName(1))).seed).not.toBe(first.seed);
    });

    it("stays as it was dealt, also when a later release would deal it another way", async () => {
      const { groupId } = await world.placeOf("ann", on(0));
      await store.openDay(groupId, dayName(0));
      const kept = { seed: "ab".repeat(32), dealers: [2, 2, 2, 2, 2, 2, 2] };
      await world.rows("UPDATE league_days SET seed = $1, dealers = $2", [kept.seed, JSON.stringify(kept.dealers)]);
      expect(await store.openDay(groupId, dayName(0))).toEqual({ groupId, day: dayName(0), ...kept });
    });

    it("is one for each account: a second start on the same day gives the first game", async () => {
      const start = await run();
      const first = { ...start, actions: [], hints: [], rev: 0, state: "playing" };
      expect(await store.openRun(start)).toEqual(first);
      await store.saveRun({ userId: "ann", day: start.day, rev: 0, actions: ["b3", "m65"], hints: ["s1"] });

      expect(await other.openRun({ ...start, lightning: false, eye: true, startedAt: on(0) + 5 })).toEqual({ ...first, actions: ["b3", "m65"], hints: ["s1"], rev: 1 });
      expect(await store.openRun({ ...(await run("bob")), lightning: false, eye: true })).toMatchObject({ userId: "bob", rev: 0, lightning: false, eye: true });
    });

    it("begun on two servers at once is still one", async () => {
      const start = await run();
      for (let round = 0; round < 10; round += 1) {
        const [first, second] = await Promise.all([store.openRun(start), other.openRun({ ...start, startedAt: on(0) + 5 })]);
        expect(second).toEqual(first);
        expect(await world.rows("DELETE FROM league_runs RETURNING user_id")).toEqual([{ user_id: "ann" }]);
      }
    });

    it("a save with an old revision changes nothing", async () => {
      const start = await run();
      await store.openRun(start);
      const tomorrow = await world.start("ann", 1);
      const save = { userId: "ann", day: start.day, hints: [] };
      expect(await store.saveRun({ ...save, rev: 0, actions: ["b3"] })).toBe(true);
      expect(await world.start("ann", 1)).toEqual(tomorrow);
      const before = await store.openRun(start);

      expect(await other.saveRun({ ...save, rev: 0, actions: ["b1"], end: { points: 9, at: on(0) } })).toBe(false);
      expect(await other.saveRun({ ...save, rev: 2, actions: ["b1"] })).toBe(false);
      expect(await store.openRun(start)).toEqual(before);
    });

    it("of two servers that save the same step one is heard", async () => {
      const start = await run();
      await store.openRun(start);
      for (let rev = 0; rev < 10; rev += 1) {
        const saved = await Promise.all([store, other].map((server, n) => server.saveRun({ userId: "ann", day: start.day, rev, actions: [`${rev}`, `${n}`], hints: [] })));
        expect([...saved].sort()).toEqual([false, true]);
        expect(await store.openRun(start)).toMatchObject({ rev: rev + 1, actions: [`${rev}`, `${saved.indexOf(true)}`] });
      }
    });

    it("that is finished has its points, also fewer than none, and goes on no more", async () => {
      const start = await run();
      await store.openRun(start);
      await store.openRun(await run("bob"));
      expect(await store.saveRun({ userId: "ann", day: start.day, rev: 0, actions: ["b0"], hints: ["s1"], end: { points: -12, at: on(0) + 9 } })).toBe(true);

      const over = { ...start, actions: ["b0"], hints: ["s1"], rev: 1, state: "finished", points: -12, finishedAt: on(0) + 9 };
      expect(await store.saveRun({ userId: "ann", day: start.day, rev: 1, actions: [], hints: [] })).toBe(false);
      expect(await other.openRun(start)).toEqual(over);
      expect(await world.rows("SELECT state, rev FROM league_runs WHERE user_id = 'bob'")).toEqual([{ state: "playing", rev: 0 }]);
    });

    it("that was not finished on its day is over without points; the others stay as they are", async () => {
      await world.start("ann", 0);
      await world.play("bob", 0, 40);
      await world.start("ann", 1);

      await store.expireRuns(on(0));
      expect(await world.rows("SELECT state FROM league_runs WHERE user_id = 'ann'")).toEqual([{ state: "playing" }, { state: "playing" }]);
      await Promise.all([store.expireRuns(on(1)), other.expireRuns(on(1))]);

      expect(await world.rows("SELECT user_id, day, state, points FROM league_runs ORDER BY user_id, day")).toEqual([
        { user_id: "ann", day: dayName(0), state: "expired", points: null },
        { user_id: "ann", day: dayName(1), state: "playing", points: null },
        { user_id: "bob", day: dayName(0), state: "finished", points: 40 }
      ]);
      expect(await store.saveRun({ userId: "ann", day: dayName(0), rev: 0, actions: ["b0"], hints: [], end: { points: 90, at: on(1) } })).toBe(false);
      expect(await world.start("ann", 0)).toMatchObject({ state: "expired" });
    });
  });

  describeIfPostgres("the bots of a day", () => {
    const results = async (): Promise<unknown> => JSON.parse(String((await world.rows("SELECT bots FROM league_days WHERE day = $1", [dayName(0)]))[0]!.bots));

    it("come one after another; one that is there stays, and after the server's own bot none is added", async () => {
      await world.accounts(["ann"]);
      const { groupId } = await world.start("ann", 0);
      await world.start("ann", 1);

      await Promise.all([store.saveBots(groupId, dayName(0), { medium: 60 }), other.saveBots(groupId, dayName(0), { hard: 0 })]);
      await store.saveBots(groupId, dayName(0), { medium: 99, epic: -4 });
      expect(await results()).toEqual({ medium: 60, hard: 0, epic: -4 });

      await store.saveBots(groupId, dayName(0), { server: 20 });
      await store.saveBots(groupId, dayName(0), { server: 30 });
      expect(await results()).toEqual({ medium: 60, hard: 0, epic: -4, server: 20 });
      expect(await world.rows("SELECT bots FROM league_days WHERE day = $1", [dayName(1)])).toEqual([{ bots: null }]);

      await store.saveBots(groupId, dayName(1), { server: 20 });
      await store.saveBots(groupId, dayName(1), { medium: 60 });
      expect(await world.rows("SELECT bots::json AS bots FROM league_days WHERE day = $1", [dayName(1)])).toEqual([{ bots: { server: 20 } }]);
    });
  });

  describeIfPostgres("the days that wait for their bots", () => {
    /** The levels 9 and 10 have a group of their own. */
    const twoGroups = (): Promise<unknown> =>
      world.rows(`INSERT INTO league_weeks (week, state, bands) VALUES ('${WEEK}', 'open', $1)`, [JSON.stringify([{ from: 1, to: 8, expected: 0 }, { from: 9, to: 10, expected: 60 }])]);
    const waiting = async (): Promise<unknown> => (await store.daysWithoutBots()).map(({ day, bots, levels, finishedLevels }) => [day, bots, [...levels].sort(), [...finishedLevels].sort()]);

    it("are those a bot has yet to play, the latest first, with the levels of the group and of who has finished", async () => {
      await world.players({ ann: 1, bob: 1, cid: 4, far: 9 });
      await twoGroups();
      await world.placeOf("far", on(0));
      const { groupId } = await world.start("ann", 0);
      for (const day of [0, 1, 2]) await world.play("bob", day, 40);
      await world.play("cid", 1, 40);
      await world.start("cid", 2);
      await store.saveBots(groupId, dayName(0), { medium: 1, hard: 2 });
      await store.saveBots(groupId, dayName(1), { server: 3 });
      expect(await waiting()).toEqual([
        [dayName(2), {}, [1, 4], [1]],
        [dayName(0), { medium: 1, hard: 2 }, [1, 4], [1]]
      ]);

      const [today] = await store.daysWithoutBots();
      expect(today).toMatchObject(await store.openDay(groupId, dayName(2)));
      await store.saveBots(groupId, dayName(0), { epic: 0 });
      expect(await waiting()).toHaveLength(1);
    });

    it("are none of a week that is closed", async () => {
      await world.accounts(["ann"]);
      const { groupId } = await world.start("ann", 0);
      expect(await waiting()).toEqual([[dayName(0), {}, [1], []]]);
      expect(await store.closeWeek(on(7))).toMatchObject({ status: "closed" });
      expect(await waiting()).toEqual([]);
      expect(await store.finishedOn(groupId, dayName(0))).toEqual([]);
    });

    it("tell who has finished: of this group and this day alone, with what the bots had", async () => {
      await world.players({ ann: 1, bob: 3, far: 9 });
      await twoGroups();
      await world.play("ann", 0, 7);
      await world.play("bob", 0, -5);
      await world.play("far", 0, 50);
      await world.play("ann", 1, 9);
      await world.start("bob", 1);
      const { groupId } = await world.placeOf("ann", on(0));
      expect(await store.finishedOn(groupId, dayName(0))).toEqual([
        { userId: "ann", level: 1, points: 7, bots: {} },
        { userId: "bob", level: 3, points: -5, bots: {} }
      ]);
      await store.saveBots(groupId, dayName(0), { medium: 60 });
      expect((await store.finishedOn(groupId, dayName(0))).map(({ bots }) => bots)).toEqual([{ medium: 60 }, { medium: 60 }]);
      expect(await store.finishedOn(groupId, dayName(1))).toEqual([{ userId: "ann", level: 1, points: 9, bots: {} }]);
    });
  });

  describeIfPostgres("a group as one of its people sees it", () => {
    let heard: ReturnType<typeof overheard>;
    let pages: PostgresLeagueStore;
    /** Numbers that stand nowhere else. */
    const [YESTERDAY, TODAY, BOTS] = [{ ann: 70_001, bob: 70_002 }, { ann: 71_001, bob: 71_002 }, { medium: 72_001, hard: 72_002, epic: 72_003 }];
    const heardOf = (words: readonly unknown[]): unknown[] => words.filter((word) => JSON.stringify(heard.rows).includes(String(word)));

    beforeEach(async () => {
      heard = overheard(world.url);
      pages = new PostgresLeagueStore(heard.pool);
      await world.accounts(["ann", "bob", "eve"]);
      await world.play("ann", 0, YESTERDAY.ann);
      await world.play("bob", 0, YESTERDAY.bob);
      await world.botsPlay({ medium: 5 });
      await world.play("bob", 1, TODAY.bob);
      await world.start("eve", 1);
      const { groupId } = await world.placeOf("bob", on(1));
      await store.saveBots(groupId, dayName(1), BOTS);
    });
    afterEach(() => pages.close());

    const seen = async (now = on(1)) => {
      const group = await pages.groupOf("ann", now);
      return { days: Object.fromEntries(group!.members.map(({ userId, days }) => [userId, Object.fromEntries(days)])), bots: Object.fromEntries(group!.bots) };
    };

    it("tells nothing of today before the own game is over, not even to the server that asks", async () => {
      const before = { days: { ann: { [dayName(0)]: YESTERDAY.ann }, bob: { [dayName(0)]: YESTERDAY.bob }, eve: {} }, bots: { [dayName(0)]: { medium: 5 } } };
      expect(await seen()).toEqual(before);
      await world.start("ann", 1);
      expect(await seen()).toEqual(before);

      expect(heardOf([TODAY.bob, ...Object.values(BOTS)])).toEqual([]);
      // What is looked for is found when it is there.
      expect(heardOf([YESTERDAY.bob])).toEqual([YESTERDAY.bob]);
    });

    it("tells all of today when the own game is over, and never who will be dealt what", async () => {
      await world.play("ann", 1, TODAY.ann);
      expect(await seen()).toEqual({
        days: { ann: { [dayName(0)]: YESTERDAY.ann, [dayName(1)]: TODAY.ann }, bob: { [dayName(0)]: YESTERDAY.bob, [dayName(1)]: TODAY.bob }, eve: {} },
        bots: { [dayName(0)]: { medium: 5 }, [dayName(1)]: BOTS }
      });
      const secrets = await world.rows("SELECT seed FROM league_groups UNION ALL SELECT seed FROM league_days UNION ALL SELECT dealers FROM league_days");
      expect(secrets).toHaveLength(5);
      expect(heardOf(secrets.map(({ seed }) => seed))).toEqual([]);
      expect(JSON.stringify(heard.rows)).not.toMatch(/"(seed|dealers|actions|hints)"/u);
    });

    it("tells the rest of a day that is over, whoever has played it", async () => {
      expect(await seen(on(2))).toMatchObject({ days: { ann: { [dayName(0)]: YESTERDAY.ann }, bob: { [dayName(1)]: TODAY.bob } }, bots: { [dayName(1)]: BOTS } });
    });

    it("names its people as they are now, in the order they came, and gives a key to who has none", async () => {
      await world.rows("UPDATE users SET public_key = NULL, username = 'Another', avatar = 'custom', updated_at = 4242 WHERE id = 'bob'");
      const group = await pages.groupOf("ann", on(1));
      const [bob] = await world.rows("SELECT public_key FROM users WHERE id = 'bob'");

      expect(group!.members.map(({ userId, name, level }) => [userId, name, level])).toEqual([["ann", "Name of ann", 1], ["bob", "Another", 1], ["eve", "Name of eve", 1]]);
      expect(group!.members[1]).toMatchObject({ publicKey: bob!.public_key, avatar: publicAvatarKey(group!.members[1]!.publicKey, "custom", 4242) });
    });

    it("is none for who has no place in this week, and holds nobody of another group", async () => {
      await world.accounts(["far"]);
      expect(await pages.groupOf("far", on(1))).toBeUndefined();
      expect(await pages.groupOf("ann", on(7))).toBeUndefined();

      await world.rows(`INSERT INTO league_groups (id, week, band, nr, seed) VALUES ('other', '${WEEK}', 0, 1, 'x')`);
      await world.rows(`INSERT INTO league_entries (week, user_id, group_id, level, joined_at) VALUES ('${WEEK}', 'far', 'other', 1, 1)`);
      await world.rows(`INSERT INTO league_days (group_id, day, seed, dealers, bots) VALUES ('other', '${dayName(0)}', 'x', '[]', '{"medium":9}')`);
      for (const [who, people, medium] of [["ann", ["ann", "bob", "eve"], 5], ["far", ["far"], 9]] as const) {
        const group = await pages.groupOf(who, on(1));
        expect(group!.members.map(({ userId }) => userId)).toEqual(people);
        expect([...group!.bots]).toEqual([[dayName(0), { medium }]]);
      }
    });
  });

  describeIfPostgres("the end of a week", () => {
    const [MEDIUM, EPIC] = [60, 90];
    const RATED = { before: 990, online: 10_000 };

    /**
     * One group. ann, level 3: five good days. bob, level 3: one bad one. cid, level 6, is measured by Epic: two days. dan began and
     * finished nothing. eve and fay, level 4, did not come: fay for the third time. gil is on level 1.
     */
    async function playWeek(): Promise<void> {
      await world.players({ ann: 3, bob: 3, cid: 6, dan: 3, eve: 4, gil: 1 });
      await world.players({ fay: 4 }, 2);
      for (const day of [0, 1, 2, 3, 6]) await world.play("ann", day, 100);
      await world.play("bob", 2, 0);
      for (const day of [1, 4]) await world.play("cid", day, 100, other);
      await world.start("dan", 6);
      await world.botsPlay({ medium: MEDIUM, hard: 70, epic: EPIC });
      await world.rows(`INSERT INTO rating_weeks (user_id, week, before, online, league) VALUES ('bob', '20270104', $1, $2, 0), ('ann', '${WEEK}', 1000, 3000, 500)`, [RATED.before, RATED.online]);
    }
    const ANN = 5 * (base + 100 - MEDIUM);
    const BOB = base - MEDIUM;
    const CID = 2 * (base + 100 - EPIC);
    const RESULTS = [
      { user_id: "ann", days: 5, points: ANN, place: 1, new_level: 4, reward: 15_000, paid_at: null },
      { user_id: "bob", days: 1, points: BOB, place: 3, new_level: 2, reward: 3_000, paid_at: null },
      { user_id: "cid", days: 2, points: CID, place: 2, new_level: 5, reward: 12_000, paid_at: null },
      { user_id: "dan", days: 0, points: 0, place: 4, new_level: 2, reward: 0, paid_at: null }
    ];
    const entries = (week = WEEK) => world.rows("SELECT user_id, days, points, place, new_level, reward, paid_at FROM league_entries WHERE week = $1 ORDER BY user_id", [week]);
    const standings = async () => Object.fromEntries((await world.rows("SELECT user_id, level, best_level, away FROM league_players")).map((row) => [row.user_id, [row.level, row.best_level, row.away]]));
    const ratings = () => world.rows(`SELECT user_id, before, online, league FROM rating_weeks WHERE week = '${WEEK}' ORDER BY user_id`);

    it("gives places, prizes, levels and ratings, and makes the next week for those who played", async () => {
      await playWeek();
      expect(await store.closeWeek(on(6))).toEqual({ status: "nothing" });

      expect(await store.closeWeek(on(7))).toEqual({ status: "closed", week: WEEK });

      expect(await entries()).toEqual(RESULTS);
      expect(await standings()).toEqual({ ann: [4, 4, 0], bob: [2, 3, 0], cid: [5, 6, 0], dan: [2, 3, 1], eve: [3, 4, 1], fay: [4, 4, 3], gil: [1, 1, 1] });
      // Equal ratings: 20 points from each who stands lower. What the online games have moved stays beside it.
      expect(await ratings()).toEqual([
        { user_id: "ann", before: 1_000, online: 3_000, league: 20_000 },
        { user_id: "bob", before: 1_000, online: 0, league: -20_000 },
        { user_id: "cid", before: 1_000, online: 0, league: 0 }
      ]);
      const bands = league.bandsOf(league.LEAGUE_LEVELS.map((_, n) => Number([2, 4, 5].includes(n + 1))));
      expect(await world.rows("SELECT week, state, absent_fall, bands::json AS bands, closed_at FROM league_weeks ORDER BY week")).toMatchObject([
        { week: WEEK, state: "closed", absent_fall: 1, closed_at: String(on(7)) },
        { week: NEXT_WEEK, state: "open", absent_fall: 1, bands, closed_at: null }
      ]);
      expect(await world.rows("SELECT user_id, state FROM league_runs WHERE state <> 'finished'")).toEqual([{ user_id: "dan", state: "expired" }]);
      expect(await store.closeWeek(on(7))).toEqual({ status: "nothing" });
      expect(await world.placeOf("ann", on(7))).toMatchObject({ level: 4 });
    });

    it("counts only what is of this week, and leaves the ones before as they were", async () => {
      await playWeek();
      await store.closeWeek(on(7));
      await world.play("ann", 8, 100);
      await world.play("bob", 9, 0);
      await world.botsPlay({ medium: MEDIUM });

      expect(await store.closeWeek(on(14))).toEqual({ status: "closed", week: NEXT_WEEK });

      expect(await entries()).toEqual(RESULTS);
      expect(await entries(NEXT_WEEK)).toEqual([
        { user_id: "ann", days: 1, points: base + 100 - MEDIUM, place: 1, new_level: 3, reward: 4_000, paid_at: null },
        { user_id: "bob", days: 1, points: BOB, place: 2, new_level: 2, reward: 2_000, paid_at: null }
      ]);
      expect(await standings()).toMatchObject({ ann: [3, 4, 0], bob: [2, 3, 0], cid: [4, 6, 1], eve: [2, 4, 2], fay: [4, 4, 4] });
      const [ann, bob] = await world.rows(`SELECT user_id, before, league FROM rating_weeks WHERE week = '${NEXT_WEEK}' ORDER BY user_id`);
      expect([ann, bob]).toMatchObject([{ user_id: "ann", before: 1_023 }, { user_id: "bob", before: 980 }]);
      expect(ann!.league).toBe(-Number(bob!.league));
      expect(ann!.league).toBeGreaterThan(0);
    });

    it("waits for the club bot of a day somebody has finished, and changes nothing until it has it", async () => {
      await playWeek();
      await world.rows("UPDATE league_days SET bots = NULL WHERE day = $1", [dayName(2)]);
      await world.rows(`UPDATE league_days SET bots = '{"medium":60}' WHERE day = $1`, [dayName(4)]);
      const [day] = await world.rows("SELECT group_id FROM league_days LIMIT 1");
      const waits = { status: "waits", days: expect.arrayContaining([2, 4].map((n) => ({ groupId: day!.group_id, day: dayName(n) }))) };

      const closing = await store.closeWeek(on(7));
      expect(closing).toEqual(waits);
      expect(closing).toMatchObject({ days: { length: 2 } });
      expect((await entries()).every(({ place }) => place === null)).toBe(true);
      expect(await world.rows("SELECT week, state FROM league_weeks")).toEqual([{ week: WEEK, state: "open" }]);

      for (const n of [2, 4]) await store.saveBots(String(day!.group_id), dayName(n), { server: 40 });
      expect(await store.closeWeek(on(7))).toEqual({ status: "closed", week: WEEK });
      expect((await entries()).map(({ points }) => points)).toEqual([4 * (base + 100 - MEDIUM) + serverBotBase + 60, serverBotBase - 40, base + 100 - EPIC + serverBotBase + 60, 0]);
    });

    it("names each day of each group that waits", async () => {
      await world.players({ low: 1, high: 9 });
      await world.rows(`INSERT INTO league_weeks (week, state, bands) VALUES ('${WEEK}', 'open', $1)`, [JSON.stringify([{ from: 1, to: 5, expected: 0 }, { from: 6, to: 10, expected: 0 }])]);
      for (const id of ["low", "high"]) await world.play(id, 0, 10);
      const groups = await world.rows("SELECT group_id FROM league_entries");
      const closing = await store.closeWeek(on(7));
      expect(closing).toMatchObject({ status: "waits", days: { length: 2 } });
      expect(closing).toMatchObject({ days: expect.arrayContaining(groups.map(({ group_id: groupId }) => ({ groupId, day: dayName(0) }))) });
    });

    it("comes also when the very first two came at once on both sides of a Monday, and each made a week", async () => {
      await world.players({ ann: 1 });
      await world.play("ann", 6, 10);
      await world.botsPlay({ medium: MEDIUM });
      await world.rows(`INSERT INTO league_weeks (week, state, bands) VALUES ('${NEXT_WEEK}', 'open', '[]')`);
      expect(await store.closeWeek(on(7))).toEqual({ status: "closed", week: WEEK });
      expect(await store.closeWeek(on(14))).toEqual({ status: "closed", week: NEXT_WEEK });
    });

    it("lets nobody fall and moves no rating when the league was off in it, or when it is not closed on its own Monday; who has the points goes up", async () => {
      for (const [how, now] of [["off", on(7)], ["late", on(8)]] as const) {
        await world.clear();
        await playWeek();
        if (how === "off") await world.rows("UPDATE league_weeks SET absent_fall = 0");

        expect(await store.closeWeek(now)).toEqual({ status: "closed", week: WEEK });
        expect(await standings(), how).toEqual({ ann: [4, 4, 0], bob: [3, 3, 0], cid: [6, 6, 0], dan: [3, 3, 0], eve: [4, 4, 0], fay: [4, 4, 2], gil: [1, 1, 0] });
        expect(await ratings(), how).toEqual([{ user_id: "ann", before: 1_000, online: 3_000, league: 500 }]);
        expect(await world.rows("SELECT week, absent_fall FROM league_weeks ORDER BY week"), how).toEqual([{ week: WEEK, absent_fall: 0 }, { week: NEXT_WEEK, absent_fall: 1 }]);
      }
    });

    it("comes for one week after another when the server was away for long, the oldest first", async () => {
      await playWeek();
      const closed = [];
      for (let closing = await store.closeWeek(on(24)); closing.status === "closed"; closing = await store.closeWeek(on(24))) closed.push(closing.week);
      expect(closed).toEqual([WEEK, NEXT_WEEK, "20270125"]);
      expect(await world.rows("SELECT week FROM league_weeks WHERE state = 'open'")).toEqual([{ week: "20270201" }]);
      expect(await standings()).toMatchObject({ ann: [4, 4, 0], eve: [4, 4, 0], fay: [4, 4, 2] });
    });

    it("comes also for a week without anybody, over the end of a year, and before there was any", async () => {
      expect(await store.closeWeek(on(7))).toEqual({ status: "nothing" });
      await world.rows(`INSERT INTO league_weeks (week, state, bands) VALUES ('20261228', 'open', '[]')`);
      expect(await store.closeWeek(Date.UTC(2027, 0, 4))).toEqual({ status: "closed", week: "20261228" });
      expect(await world.rows("SELECT week FROM league_weeks WHERE state = 'open'")).toEqual([{ week: "20270104" }]);
    });

    it("counted by two servers at once is counted once, whoever comes into the next one meanwhile", async () => {
      await playWeek();
      const [first, second, joining] = await Promise.all([store.closeWeek(on(7)), other.closeWeek(on(7)), store.join("gil", on(7))]);
      expect([first.status, second.status].sort()).toEqual(["closed", "nothing"]);
      expect(["counting", "in"]).toContain(joining.status);
      expect(await entries()).toEqual(RESULTS);
      expect(await standings()).toMatchObject({ ann: [4, 4, 0], bob: [2, 3, 0], eve: [3, 4, 1], fay: [4, 4, 3] });
    });

    it("dies with the server after any statement, and the next server finds all of it or nothing", async () => {
      await playWeek();
      const before = await world.books();
      let deaths = 0;
      for (let statements = 0; ; statements += 1) {
        const pool = new DyingPool(world.url);
        pool.left = statements;
        await new PostgresLeagueStore(pool as never).closeWeek(on(7)).catch(() => undefined);
        await pool.end();
        if (!pool.isDead) break;
        deaths += 1;
        expect(await world.books(), `died after ${statements}`).toEqual(before);
      }
      expect(deaths).toBeGreaterThan(10);
      expect(await entries()).toEqual(RESULTS);
      const after = await world.books();
      expect(await other.closeWeek(on(7))).toEqual({ status: "nothing" });
      expect(await world.books()).toEqual(after);
    });

    it("and the deletion of accounts at the same moment do not wait for each other", async () => {
      const people = many(20);
      for (let round = 0; round < 10; round += 1) {
        await world.clear();
        await world.players(Object.fromEntries(people.map((id) => [id, 3])));
        await Promise.all(people.map((id, n) => world.play(id, 0, 50, world.stores[n % 2]!)));
        await world.botsPlay({ medium: MEDIUM });
        const goes = people.filter((_, n) => n % 3 === round % 3);

        const answers = await Promise.allSettled([store.closeWeek(on(7)), ...goes.map((id) => world.storage.hardDeleteUser(id)), other.closeWeek(on(7))]);

        expect(reasons(answers)).toBe("".padEnd(answers.length - 1));
        const stays = people.filter((id) => !goes.includes(id)).map((user_id) => ({ user_id }));
        for (const table of ["league_players", "league_entries", "rating_weeks"]) expect(await world.rows(`SELECT user_id FROM ${table} ORDER BY user_id`), table).toEqual(stays);
        expect(await world.rows("SELECT COUNT(*)::int AS open FROM league_entries WHERE place IS NULL")).toEqual([{ open: 0 }]);
      }
    });
  });
});
