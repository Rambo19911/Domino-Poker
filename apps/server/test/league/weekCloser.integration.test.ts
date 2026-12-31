import { league, parcelKind } from "@domino-poker/shared";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { LeagueKeeper } from "../../src/league/LeagueKeeper.js";
import type { LeagueStanding } from "../../src/league/LeagueTables.js";
import { mountLeague, type LeagueModule } from "../../src/league/mountLeague.js";
import { PostgresLeagueStore } from "../../src/league/PostgresLeagueStore.js";
import { WeekCloser } from "../../src/league/WeekCloser.js";
import { ParcelStore } from "../../src/storage/ParcelStore.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { FakeClock } from "../cup/fakeClock.js";
import { DyingPool } from "../dyingPool.js";
import { dayName, LeagueWorld, on, WEEK } from "./leagueWorld.js";
import { PACE } from "./tableWorld.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

const [WEDNESDAY, SUNDAY, MONDAY] = [2, 6, 7];
const REF = `league:${WEEK}`;
let world: LeagueWorld;
let mounted: LeagueModule | undefined;

/** What closes the weeks at one server, over its own store. */
class Server {
  isOn = true;
  now: number;
  /** Who was told that a prize waits, and that the game of a day has its points. */
  readonly prizes: string[] = [];
  readonly told: { readonly userId: string; readonly standing: LeagueStanding }[] = [];
  readonly closer: WeekCloser;

  constructor(store: PostgresLeagueStore, day: number) {
    this.now = on(day);
    const keeper = new LeagueKeeper({ store, tell: (userId, standing) => this.told.push({ userId, standing }) });
    this.closer = new WeekCloser({
      store,
      standIn: (missing) => keeper.standIn(missing),
      isOn: () => this.isOn,
      prizeCame: (userId) => this.prizes.push(userId),
      clock: () => this.now
    });
  }

  async roundOn(day: number): Promise<void> {
    this.now = on(day);
    await this.closer.round();
  }
}

const boxes = () => world.rows("SELECT user_id, ref, kind, coins::int AS coins FROM parcels WHERE reason = 'league_reward' ORDER BY user_id, ref");
/** What each says as it opens. */
const reasons = async () => Object.fromEntries((await world.rows("SELECT user_id, params::json AS why FROM parcels WHERE reason = 'league_reward'")).map((row) => [row.user_id, row.why]));
const paidInto = async () => (await world.rows("SELECT user_id, ref, delta FROM coin_ledger WHERE reason = 'league_reward' ORDER BY user_id, ref")).map((row) => [row.user_id, row.ref, row.delta]);
const unpaid = async () => (await world.rows("SELECT COUNT(*)::int AS n FROM league_entries WHERE reward > 0 AND paid_at IS NULL"))[0]!.n;
const levels = async () => Object.fromEntries((await world.rows("SELECT user_id, level FROM league_players")).map((row) => [row.user_id, row.level]));
const absentFall = async () => Object.fromEntries((await world.rows("SELECT week, absent_fall FROM league_weeks")).map((row) => [row.week, row.absent_fall]));
const weekName = (nr: number): string => dayName(7 * nr);

/** Opens all that waits for the account, each box four times at once, and gives what the purse got for it. */
async function openAll(userId: string): Promise<number> {
  const parcels = new ParcelStore(world.storage);
  let awarded = 0;
  for (const { ref } of await parcels.waiting(userId, [], 1)) {
    for (const answer of await Promise.all([1, 2, 3, 4].map(() => parcels.open(userId, ref, 1)))) awarded += typeof answer === "string" ? 0 : answer.awarded;
  }
  return awarded;
}

/** ann has the whole prize of level 3, bob a fifth of it, cid two fifths of that of level 6; dan has finished nothing and eve did not come. No club bot has played bob's day. */
async function playWeek(): Promise<void> {
  await world.clear();
  await world.players({ ann: 3, bob: 3, cid: 6, dan: 3, eve: 4 });
  for (const day of [0, 1, 3, 4, 5, SUNDAY]) await world.play("ann", day, 100);
  for (const day of [1, 4]) await world.play("cid", day, 100);
  await world.start("dan", SUNDAY);
  await world.botsPlay({ medium: 60, hard: 70, epic: 90 });
  await world.play("bob", WEDNESDAY, 0);
}
const BOXES = [
  { user_id: "ann", ref: REF, kind: "club", coins: 15_000 },
  { user_id: "bob", ref: REF, kind: "small", coins: 3_000 },
  { user_id: "cid", ref: REF, kind: "club", coins: 12_000 }
];
const PAID = BOXES.map(({ user_id: userId, ref, coins }) => [userId, ref, coins]);

/** Everybody opens what they have, and it is what the week has brought them, to the coin. */
async function expectPaidOnce(): Promise<void> {
  expect(await boxes()).toEqual(BOXES);
  expect(await unpaid()).toBe(0);
  for (const { user_id: userId, coins } of BOXES) expect(await openAll(userId)).toBe(coins);
  expect(await paidInto()).toEqual(PAID);
}

describeIfPostgres("the end of a week at a server (real PostgreSQL)", () => {
  beforeAll(async () => {
    world = await LeagueWorld.open();
  });
  afterAll(() => world.close());
  beforeEach(() => world.clear());
  afterEach(async () => {
    await mounted?.stop();
    mounted = undefined;
  });

  describeIfPostgres("the prize", () => {
    it("comes by itself at midnight: it lies ready as a parcel, and its opening pays it once", async () => {
      await world.players({ ann: 3 });
      for (const day of [0, 1, 2, 3]) await world.play("ann", day, 100);
      const clock = new FakeClock(on(SUNDAY));
      const came: string[] = [];
      const mount = { databaseUrl: world.url, clock: clock.now, createScheduler: clock.createScheduler, pace: PACE, botsWait: () => undefined };
      mounted = mountLeague({ ...mount, prizeCame: (userId) => came.push(userId) })!;
      clock.advance(22 * 3_600_000);
      expect(await boxes()).toEqual([]);

      clock.advance(3_600_000);
      // Sooner than the next round of a minute.
      await vi.waitFor(async () => expect(await unpaid()).toBe(0), 20_000);
      await vi.waitFor(async () => expect(await boxes()).toEqual([{ user_id: "ann", ref: REF, kind: "club", coins: 12_000 }]), 20_000);
      await vi.waitFor(() => expect(came).toEqual(["ann"]));
      expect(await openAll("ann")).toBe(12_000);
      expect(await paidInto()).toEqual([["ann", REF, 12_000]]);
      expect(await absentFall()).toEqual({ [WEEK]: 1, [weekName(1)]: 1 });
    });

    it("closed twice, by one server and by another, the week is paid once", async () => {
      await playWeek();
      const [one, other] = world.stores.map((store) => new Server(store, MONDAY));
      await one!.closer.round();
      const after = await world.books();
      await one!.closer.round();
      await other!.closer.round();
      await one!.roundOn(MONDAY + 1);

      expect(await world.books()).toEqual(after);
      expect([one!.prizes, other!.prizes]).toEqual([["ann", "bob", "cid"], []]);
      await expectPaidOnce();
      // Opened boxes are not laid again either.
      other!.closer.dayBegan();
      await other!.closer.round();
      await world.rows("UPDATE league_entries SET paid_at = NULL");
      await new Server(world.stores[0], MONDAY).closer.round();
      expect(await paidInto()).toEqual(PAID);
      expect(await Promise.all(BOXES.map(({ user_id: userId }) => openAll(userId)))).toEqual([0, 0, 0]);
    });

    it("says of which week it is, with the level of that week and the days that were finished: all of them, though five bring the whole prize", async () => {
      await playWeek();
      await new Server(world.stores[0], MONDAY).closer.round();
      expect(await levels()).toMatchObject({ ann: 4, cid: 5 });
      expect(await reasons()).toEqual({
        ann: { of: "leagueWeek", week: WEEK, level: 3, days: 6 },
        bob: { of: "leagueWeek", week: WEEK, level: 3, days: 1 },
        cid: { of: "leagueWeek", week: WEEK, level: 6, days: 2 }
      });
      const [laid] = await new ParcelStore(world.storage).waiting("ann", [], 1);
      expect(laid).toMatchObject({ coins: 15_000, why: { of: "leagueWeek", week: WEEK, days: 6 } });
    });

    it("a server that dies after any statement on the way leaves nothing unpaid and nothing paid twice", async () => {
      let isClosedUnpaid = 0;
      let deaths = 0;
      for (let statements = 0; ; statements += 1) {
        await playWeek();
        const pool = new DyingPool(world.url);
        pool.left = statements;
        await new Server(new PostgresLeagueStore(pool as never), MONDAY).closer.round().catch(() => undefined);
        await pool.end();
        if (!pool.isDead) break;
        deaths += 1;
        const [week] = await world.rows("SELECT state FROM league_weeks ORDER BY week LIMIT 1");
        if (week!.state === "closed" && Number(await unpaid()) > 0) isClosedUnpaid += 1;
        // Laid and said to be paid are one: a parcel is never there without the other.
        expect((await boxes()).length + Number(await unpaid()), `died after ${statements}`).toBe(week!.state === "closed" ? BOXES.length : 0);

        await new Server(world.stores[0], MONDAY).closer.round();
        await expectPaidOnce();
        expect(await levels(), `died after ${statements}`).toEqual({ ann: 4, bob: 2, cid: 5, dan: 2, eve: 3 });
      }
      expect(deaths).toBeGreaterThan(25);
      expect(isClosedUnpaid).toBeGreaterThan(3);
      await expectPaidOnce();
    });

    it("of more people than are paid at a time is laid once for each, by four servers at once of which one dies on the way", async () => {
      const people = Array.from({ length: 250 }, (_, n) => `p${String(n).padStart(3, "0")}`);
      await world.accounts(people);
      await world.rows(`INSERT INTO league_weeks (week, state, bands, closed_at) VALUES ($1, 'closed', '[]', 1), ($2, 'open', '[]', NULL)`, [WEEK, weekName(1)]);
      await world.rows(`INSERT INTO league_groups (id, week, band, nr, seed) VALUES ('g', $1, 0, 0, 'x')`, [WEEK]);
      await world.rows(
        `INSERT INTO league_entries (week, user_id, group_id, level, joined_at, days, points, place, new_level, reward)
         SELECT $1, id, 'g', 1, 1, 1, 1, 1, 1, 1000 * nr FROM UNNEST($2::text[]) WITH ORDINALITY AS p (id, nr)`,
        [WEEK, people]
      );
      const pool = new DyingPool(world.url);
      pool.left = 150;
      const stores = [...world.stores, PostgresLeagueStore.open(world.url), new PostgresLeagueStore(pool as never)];
      const rounds = await Promise.allSettled(stores.map((store) => new Server(store, MONDAY).closer.round()));
      await Promise.all([stores[2]!.close(), pool.end()]);

      expect(rounds.slice(0, 3).map(({ status }) => status)).toEqual(["fulfilled", "fulfilled", "fulfilled"]);
      expect(await unpaid()).toBe(0);
      expect(await boxes()).toEqual(people.map((id, n) => ({ user_id: id, ref: REF, kind: parcelKind({ coins: 1_000 * (n + 1) }), coins: 1_000 * (n + 1) })));
    });

    it("and the deletion of accounts at the same moment do not wait for each other", async () => {
      const people = Array.from({ length: 20 }, (_, n) => `p${String(n).padStart(2, "0")}`);
      for (let round = 0; round < 10; round += 1) {
        await world.clear();
        await world.players(Object.fromEntries(people.map((id) => [id, 3])));
        await Promise.all(people.map((id) => world.play(id, 0, 50)));
        await world.botsPlay({ medium: 60 });
        await world.stores[0].closeWeek(on(MONDAY));
        const goes = people.filter((_, n) => n % 3 === round % 3);

        const answers = await Promise.allSettled([...world.stores.map((store) => new Server(store, MONDAY).closer.round()), ...goes.map((id) => world.storage.hardDeleteUser(id))]);

        expect(answers.filter(({ status }) => status === "rejected")).toEqual([]);
        expect((await boxes()).map((box) => box.user_id)).toEqual(people.filter((id) => !goes.includes(id)));
        expect(await unpaid()).toBe(0);
      }
    });
  });

  describeIfPostgres("a day without its club bot", () => {
    it("is played by the server's own bot, and who finished it is told once more", async () => {
      await playWeek();
      const server = new Server(world.stores[0], MONDAY);
      await server.closer.round();

      const [day] = await world.rows("SELECT bots::json AS bots FROM league_days WHERE day = $1", [dayName(WEDNESDAY)]);
      const points = (day!.bots as { readonly server: number }).server;
      expect(day!.bots).toEqual({ server: expect.any(Number) });
      expect(server.told).toEqual([{ userId: "bob", standing: { status: "over", day: dayName(WEDNESDAY), points: 0 } }]);
      const [bob] = await world.rows("SELECT points FROM league_entries WHERE user_id = 'bob'");
      expect(bob!.points).toBe(league.dayPoints(0, points, league.LEAGUE_CONFIG.serverBotBase));
    });
  });

  describeIfPostgres("nobody falls", () => {
    it("for a week in which the switch of a whole server was off for a moment", async () => {
      await world.players({ ann: 3 });
      await world.placeOf("ann", on(0));
      const clock = new FakeClock(on(0));
      let isOn = true;
      mounted = mountLeague({ databaseUrl: world.url, clock: clock.now, createScheduler: clock.createScheduler, pace: PACE, botsWait: () => undefined, isOn: () => isOn })!;
      isOn = false;
      mounted.switched();
      isOn = true;
      await vi.waitFor(async () => expect(await absentFall()).toEqual({ [WEEK]: 0 }), 20_000);
    });

    const LEVELS = { ann: 10, bob: 7, cid: 3 };

    it("for two weeks in which the league was off, nor for a third in which nobody finished a game; then those who stay away do", async () => {
      await world.players(LEVELS);
      await world.placeOf("ann", on(0));
      const server = new Server(world.stores[0], 0);
      await server.closer.round();
      expect(await absentFall()).toEqual({ [WEEK]: 1 });
      server.isOn = false;
      for (const day of [WEDNESDAY, SUNDAY, MONDAY, MONDAY + SUNDAY]) await server.roundOn(day);
      server.isOn = true;
      for (const nr of [2, 3]) await server.roundOn(7 * nr);

      expect(await levels()).toEqual(LEVELS);
      expect(await absentFall()).toEqual({ [weekName(0)]: 0, [weekName(1)]: 0, [weekName(2)]: 0, [weekName(3)]: 1 });
      expect(await world.rows("SELECT DISTINCT away FROM league_players")).toEqual([{ away: 0 }]);

      await world.accounts(["new"]);
      await world.play("new", 21, 10);
      await server.roundOn(28);
      expect(await levels()).toEqual({ ann: 9, bob: 6, cid: 2, new: 1 });
    });

    it("for both weeks when the league was off over the midnight between them, and no round has seen it", async () => {
      await world.players(LEVELS);
      await world.play("bob", 0, 0);
      await world.botsPlay({ epic: 60 });
      const server = new Server(world.stores[0], SUNDAY);
      server.isOn = false;
      server.closer.switched();
      server.now = on(MONDAY);
      server.isOn = true;
      await server.closer.round();
      expect(await absentFall()).toEqual({ [weekName(0)]: 0, [weekName(1)]: 0 });
      expect(await levels()).toEqual(LEVELS);
    });

    it("for three weeks in which the server was away, and the prize of the first is paid all the same", async () => {
      await world.players(LEVELS);
      await world.play("bob", 0, -500);
      await world.botsPlay({ epic: 60 });
      await new Server(world.stores[0], 22).closer.round();

      expect(await levels()).toEqual(LEVELS);
      expect(await absentFall()).toEqual({ [weekName(0)]: 0, [weekName(1)]: 0, [weekName(2)]: 0, [weekName(3)]: 1 });
      expect(await boxes()).toEqual([{ user_id: "bob", ref: REF, kind: "small", coins: 7_000 }]);
    });

    it("for a week in which the league was off for a moment between two rounds; the week before it counts", async () => {
      await world.players(LEVELS);
      await world.play("ann", 0, 500);
      await world.botsPlay({ epic: 60 });
      const server = new Server(world.stores[0], SUNDAY);
      await server.closer.round();
      // On Monday, before the week is closed: what is off is the new one.
      server.now = on(MONDAY);
      server.isOn = false;
      server.closer.switched();
      server.isOn = true;
      server.closer.switched();
      await server.closer.round();
      expect(await absentFall()).toEqual({ [weekName(0)]: 1, [weekName(1)]: 0 });
      expect(await levels()).toEqual({ ann: 9, bob: 6, cid: 2 });
      await server.closer.round();
      await server.roundOn(14);
      expect(await levels()).toEqual({ ann: 9, bob: 6, cid: 2 });
      expect(await absentFall()).toMatchObject({ [weekName(2)]: 1 });
    });
  });
});
