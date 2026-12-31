import { league } from "@domino-poker/shared";
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";

import { mountLeague } from "../../src/league/mountLeague.js";
import { PostgresLeagueStore } from "../../src/league/PostgresLeagueStore.js";
import type { RatedGame } from "../../src/storage/OutcomeRecorder.js";
import { FakeClock } from "../cup/fakeClock.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { DyingPool } from "../dyingPool.js";
import { LeagueWorld, MONDAY, on, WEEK } from "./leagueWorld.js";
import { ratingBooks, RoomsServer } from "./ratingWorld.js";
import { PACE } from "./tableWorld.js";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

/** The rating after games in the rooms, which are played and written as a server does, on real PostgreSQL. */

const NEXT_MONDAY = MONDAY + 7 * 86_400_000;
const NEXT_WEEK = "20270118";
const TABLE = ["ann", "bob", "cid", "dan"] as const;
/** What a game among equals moves, from the first place to the last, in thousandths. */
const AMONG_EQUALS = [6_000, 2_000, -2_000, -6_000];

let world: LeagueWorld;
let store: PostgresLeagueStore;
let other: PostgresLeagueStore;

/** Who has which place, the first first; who left comes last. */
const orderOf = (told: RatedGame | undefined): readonly string[] => [...told!.seats].sort((one, two) => (one.place ?? 9) - (two.place ?? 9)).map(({ userId }) => userId);
const books = () => ratingBooks(world);
const onlineOf = async (week = WEEK) => Object.fromEntries((await books()).weeks.filter((row) => row.week === week).map((row) => [row.user_id, row.online]));
const reasons = (answers: readonly PromiseSettledResult<unknown>[]): string => answers.map((answer) => (answer.status === "rejected" ? String(answer.reason) : "")).join("");
const game = (matchId: string, order: readonly string[] = TABLE, endedAt = on(1)): RatedGame => ({ matchId, endedAt, seats: order.map((userId, nr) => ({ userId, place: nr + 1 })) });

describeIfPostgres("the rating after online games (real PostgreSQL)", () => {
  beforeAll(async () => {
    world = await LeagueWorld.open();
    [store, other] = world.stores;
  });
  afterAll(() => world.close());
  beforeEach(async () => {
    await world.clear();
    await world.rows("TRUNCATE matches, match_events");
    await world.accounts([...TABLE, "eve"]);
  });

  describeIfPostgres("which games count", () => {
    it("a room of four accounts moves the rating of all four by their places, and each reads their own", async () => {
      const server = new RoomsServer(world, on(1));
      const { matchId, told } = await server.play(TABLE);
      const order = orderOf(told);

      const read = await Promise.all([...order, "eve"].map((id) => server.ratings.after(id, matchId)));

      expect(read).toEqual([{ now: 1_006, change: 6 }, { now: 1_002, change: 2 }, { now: 998, change: -2 }, { now: 994, change: -6 }, undefined]);
      expect(await onlineOf()).toEqual(Object.fromEntries(order.map((id, nr) => [id, AMONG_EQUALS[nr]])));
      expect((await books()).games).toHaveLength(4);
    });

    it.each([
      ["three accounts and a bot", ["ann", "bob", "cid", null]],
      ["three accounts and a guest", ["ann", "bob", "cid", "guest"]],
      ["one account on two devices", ["ann", "bob", "cid", "device of ann"]]
    ])("%s do not", async (_name, table) => {
      const server = new RoomsServer(world, on(1));
      const { matchId, told } = await server.play(table);
      await server.round(2);

      expect(told).toBeUndefined();
      expect(await server.ratings.after("ann", matchId)).toBeUndefined();
      expect(await books()).toEqual({ weeks: [], games: [] });
    });

    it("who has left is last, whatever the bot in their seat has won, and those who left are equal", async () => {
      const server = new RoomsServer(world, on(1));
      const { matchId, told } = await server.play(TABLE, { leaves: ["ann", "cid"] });
      const [first, second] = orderOf(told);

      expect(new Set([first, second])).toEqual(new Set(["bob", "dan"]));
      await server.ratings.after("ann", matchId);
      expect(await onlineOf()).toEqual({ ann: -4_000, cid: -4_000, [first!]: 6_000, [second!]: 2_000 });
    });

    it("a room that everybody has left has no result, and moves nothing", async () => {
      const server = new RoomsServer(world, on(1));
      const { told } = await server.play(TABLE, { leaves: TABLE });
      await server.round(2);
      expect(told).toBeUndefined();
      expect((await books()).weeks).toEqual([]);
    });
  });

  describeIfPostgres("once", () => {
    it("the same game told again, by the same server and by another at the same moment, counts once", async () => {
      const [first, ...again] = await Promise.all([store, other, store, other].map((server) => server.countGame(game("m"))).concat(store.countGame(game("m"))));
      expect([first, ...again].sort()).toEqual(["already", "already", "already", "already", "counted"]);
      const after = await books();
      expect(await other.countGame(game("m", [...TABLE].reverse()))).toBe("already");
      expect(await books()).toEqual(after);
      expect(await onlineOf()).toEqual({ ann: 6_000, bob: 2_000, cid: -2_000, dan: -6_000 });
    });

    it("two games of the same people that end at the same moment both count", async () => {
      for (let round = 0; round < 10; round += 1) {
        const [one, two] = [`one ${round}`, `two ${round}`];
        expect(await Promise.all([store.countGame(game(one)), other.countGame(game(two, [...TABLE].reverse()))])).toEqual(["counted", "counted"]);
      }
      // What the one brings the other takes away again.
      expect(await onlineOf()).toEqual({ ann: 0, bob: 0, cid: 0, dan: 0 });
      expect((await books()).games).toHaveLength(80);
    });

    it("a server that dies with any statement of the counting leaves nothing half done, and the next one counts the game once, the same", async () => {
      const { matchId, told } = await new RoomsServer(world, on(1)).play(TABLE, { isCounted: false });
      await store.countGame(told!);
      const whole = await books();
      let deaths = 0;
      for (let statements = 0; ; statements += 1) {
        await world.rows("TRUNCATE rating_weeks, rating_games, league_weeks CASCADE");
        // There was a game before it: a league that has not begun looks for no old ones.
        await world.rows(`INSERT INTO league_weeks (week, state, bands) VALUES ('${WEEK}', 'open', '[]')`);
        const pool = new DyingPool(world.url);
        pool.left = statements;
        await new PostgresLeagueStore(pool as never).countGame(told!).catch(() => undefined);
        await pool.end();
        const { games } = await books();
        expect([0, 4]).toContain(games.length);

        const next = new RoomsServer(world, told!.endedAt, other);
        await next.round();
        await next.round();
        expect(await books(), `died after ${statements}`).toEqual(whole);
        expect(await next.ratings.after(orderOf(told)[0]!, matchId)).toEqual({ now: 1_006, change: 6 });
        if (!pool.isDead) break;
        deaths += 1;
      }
      expect(deaths).toBeGreaterThan(6);
    });
  });

  describeIfPostgres("what the database still holds of a game that nobody has counted", () => {
    it("is all that the server was told of it, also of who has left", async () => {
      await store.countGame(game("before"));
      const server = new RoomsServer(world, on(1));
      const plays = [await server.play(TABLE, { isCounted: false }), await server.play(TABLE, { leaves: ["bob"], isCounted: false })];
      await server.play(["ann", "bob", "cid", null], { isCounted: false });

      const kept = await store.uncountedGames(on(0), on(6));
      expect(kept).toEqual(plays.map(({ told }) => told));

      await server.round();
      expect((await books()).games).toHaveLength(12);
      expect(await store.uncountedGames(on(0), on(6))).toEqual([]);
    });

    it("is taken a minute after its end, not sooner, and after more than two weeks not any more", async () => {
      await store.countGame(game("before"));
      const server = new RoomsServer(world, on(1));
      await server.play(TABLE, { isCounted: false });
      const late = new RoomsServer(world, server.clock.now() + 15 * 86_400_000);
      await late.round();
      server.clock.advance(59_999);
      await server.ratings.round();
      expect((await books()).games).toHaveLength(4);
      server.clock.advance(1);
      await server.ratings.round();
      expect((await books()).games).toHaveLength(8);
    });

    it("counts only when it is whole: without somebody's place it waits, and moves nobody", async () => {
      await store.countGame(game("before"));
      const server = new RoomsServer(world, on(1));
      const { matchId } = await server.play(TABLE, { isCounted: false });
      await world.rows("UPDATE player_game_results SET id = 'x' || id WHERE user_id = 'cid'");
      await server.round(2);
      expect((await books()).games).toHaveLength(4);
      await world.rows("UPDATE player_game_results SET id = SUBSTR(id, 2) WHERE user_id = 'cid'");
      await server.round();
      expect(await server.ratings.after("cid", matchId)).toBeDefined();
    });

    it("is of no use before the league has its first week: games from before are not looked for", async () => {
      const server = new RoomsServer(world, on(-3));
      await server.play(TABLE, { isCounted: false });
      await server.round(2);
      expect(await world.rows("SELECT * FROM league_weeks")).toEqual([]);
      await store.countGame(game("first"));
      await server.round(2);
      expect((await books()).games.map(({ match_id }) => match_id)).toEqual(["first", "first", "first", "first"]);
    });
  });

  describeIfPostgres("the night to Monday", () => {
    /** Ann and Bob have played in the league: 20 points from Bob to Ann when the week is closed. */
    const leagueWeek = async (): Promise<void> => {
      await world.play("ann", 0, 100);
      await world.play("bob", 0, 10);
      await world.botsPlay({ medium: 50 });
    };

    it("a game that ends after midnight waits for the closing, over a restart too, and begins the new week with what the old one ended with", async () => {
      await leagueWeek();
      const server = new RoomsServer(world, NEXT_MONDAY + 1);
      const { matchId, told } = await server.play(TABLE);
      expect(await server.ratings.after("ann", matchId)).toBeUndefined();
      await server.round(2);
      expect(await books()).toEqual({ weeks: [], games: [] });

      const next = new RoomsServer(world, server.clock.now(), other);
      expect(await other.closeWeek(next.clock.now())).toEqual({ status: "closed", week: WEEK });
      await next.round();

      const { weeks, games } = await books();
      expect(weeks.filter(({ week }) => week === NEXT_WEEK).map(({ user_id, before }) => [user_id, before])).toEqual([["ann", 1_020], ["bob", 980], ["cid", 1_000], ["dan", 1_000]]);
      expect(games.map(({ match_id, week }) => [match_id, week])).toEqual(TABLE.map(() => [matchId, NEXT_WEEK]));
      expect(await next.ratings.after("ann", matchId)).toMatchObject({ change: expect.any(Number) });
      expect(told).toBeDefined();
    });

    it("one that ended before midnight still counts in its week, and in the next one when that is closed by then", async () => {
      await leagueWeek();
      expect(await store.countGame(game("in time", TABLE, NEXT_MONDAY - 1))).toBe("counted");
      await store.closeWeek(NEXT_MONDAY);
      expect(await store.countGame(game("late", TABLE, NEXT_MONDAY - 1))).toBe("counted");

      expect(await onlineOf(WEEK)).toEqual({ ann: 6_000, bob: 2_000, cid: -2_000, dan: -6_000 });
      const ann = (await books()).weeks.filter(({ user_id }) => user_id === "ann");
      expect(ann).toMatchObject([{ week: WEEK, before: 1_000, online: 6_000, league: 20_000 }, { week: NEXT_WEEK, before: 1_026 }]);
    });

    it("games that end while two servers close the week count once each, and no closing loses what one has moved", async () => {
      for (let round = 0; round < 10; round += 1) {
        await world.clear();
        await world.rows("TRUNCATE matches, match_events");
        await world.accounts(TABLE);
        await leagueWeek();
        const old = game("old", TABLE, NEXT_MONDAY - 1);
        const young = game("young", [...TABLE].reverse(), NEXT_MONDAY + 1);
        const at = NEXT_MONDAY + 2;

        const answers = await Promise.allSettled([store.countGame(old), store.closeWeek(at), other.countGame(young), other.closeWeek(at), store.countGame(young), other.countGame(old)]);

        expect(reasons(answers)).toBe("");
        // What was told that the week is being closed comes again, as from the database.
        for (const again of [old, young]) expect(["counted", "already"]).toContain(await store.countGame(again));
        const { weeks, games } = await books();
        expect(games).toHaveLength(8);
        // From one week to the next nothing is lost, and nothing is there twice: what the games have moved is what the weeks hold.
        for (const id of TABLE) {
          const rows = weeks.filter(({ user_id }) => user_id === id).map((row) => ({ userId: id, week: String(row.week), before: Number(row.before), online: Number(row.online), league: Number(row.league) }));
          expect(rows.reduce((sum, { online }) => sum + online, 0)).toBe(games.filter(({ user_id }) => user_id === id).reduce((sum, { delta }) => sum + Number(delta), 0));
          for (const [nr, row] of rows.entries()) expect(row.before).toBe(league.ratingOf(rows[nr - 1]));
        }
      }
    });
  });

  describeIfPostgres("an account that is deleted", () => {
    it("before the game is counted: the others count among themselves, told by the server or by the database", async () => {
      await store.countGame(game("before", ["eve", "x", "y", "z"]));
      const server = new RoomsServer(world, on(1));
      const { matchId, told } = await server.play(TABLE, { isCounted: false });
      const [first, second, third, fourth] = orderOf(told);
      await world.storage.anonymizeUserInMatches(second!);
      await world.storage.hardDeleteUser(second!);

      await server.round(2);
      const three = { eve: 0, [first!]: 4_000, [third!]: 0, [fourth!]: -4_000 };
      expect(await onlineOf()).toEqual(three);
      expect(await server.ratings.after(second!, matchId)).toBeUndefined();

      await world.rows("TRUNCATE rating_weeks, rating_games");
      server.ratings.record(told!);
      await server.ratings.after(first!, matchId);
      expect(await onlineOf()).toEqual({ [first!]: 4_000, [third!]: 0, [fourth!]: -4_000 });
    });

    it("at the same moment: neither waits for the other for ever, and the others keep what they have", async () => {
      for (let round = 0; round < 10; round += 1) {
        await world.clear();
        await world.accounts(TABLE);
        const answers = await Promise.allSettled([store.countGame(game("a")), world.storage.hardDeleteUser("cid"), other.countGame(game("b")), world.storage.hardDeleteUser("ann"), store.countGame(game("a"))]);
        expect(reasons(answers)).toBe("");
        const { weeks, games } = await books();
        expect(weeks.map(({ user_id }) => user_id)).toEqual(["bob", "dan"]);
        expect(games.map(({ match_id, user_id }) => [match_id, user_id])).toEqual([["a", "bob"], ["a", "dan"], ["b", "bob"], ["b", "dan"]]);
      }
    });
  });

  it("no more than 40 points in a week, both sources together; each game tells what it has moved of what is seen", async () => {
    await world.play("ann", 0, 100);
    await world.play("bob", 0, 10);
    await world.botsPlay({ medium: 50 });
    for (let nr = 0; nr < 5; nr += 1) await store.countGame(game(`won ${nr}`));
    expect(await store.ratingInGame("ann", "won 4")).toEqual({ now: 1_030, change: 6 });
    await store.closeWeek(NEXT_MONDAY);

    // 30 from the rooms and 20 from the league.
    const [ann] = (await books()).weeks;
    expect(ann).toMatchObject({ user_id: "ann", before: 1_000, online: 30_000, league: 20_000 });
    for (let nr = 0; nr < 9; nr += 1) await store.countGame(game(`next ${nr}`, TABLE, NEXT_MONDAY + 1));
    const read = await Promise.all(["next 0", "next 7", "next 8"].map((id) => store.ratingInGame("ann", id)));
    expect(read[0]!.now - read[0]!.change).toBe(1_040);
    expect(read[1]!.now).toBeLessThanOrEqual(1_080);
    for (let nr = 9; nr < 20; nr += 1) await store.countGame(game(`next ${nr}`, TABLE, NEXT_MONDAY + 1));
    expect(await store.ratingInGame("ann", "next 19")).toEqual({ now: 1_080, change: 0 });
    expect(await store.ratingInGame("dan", "next 19")).toMatchObject({ change: 0 });
  });

  it("the league of a server counts the games it is told, and looks for those left behind as it starts; its switch changes nothing", async () => {
    await store.countGame(game("before", ["eve", "x", "y", "z"]));
    const { told: left } = await new RoomsServer(world, on(1)).play(TABLE, { isCounted: false });
    const clock = new FakeClock(left!.endedAt + 60_000);
    const mounted = mountLeague({ databaseUrl: world.url, clock: clock.now, createScheduler: clock.createScheduler, pace: PACE, botsWait: () => undefined, isOn: () => false })!;
    await vi.waitFor(async () => expect((await books()).games).toHaveLength(5), 20_000);

    mounted.rated(game("now"));
    expect((await mounted.pages.rating("ann", "now")).rating).toMatchObject({ change: expect.any(Number) });
    expect(await mounted.pages.rating("eve", "now")).toEqual({ rating: null });
    mounted.rated(game("last"));
    await mounted.stop();
    expect((await books()).games).toHaveLength(13);
  });

  it("when the database is away as a game ends, the server goes on, says no name in its log, and counts the game later", async () => {
    await store.countGame(game("before", ["eve", "x", "y", "z"]));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const pool = new DyingPool(world.url);
    pool.left = 0;
    const broken = new RoomsServer(world, on(1), new PostgresLeagueStore(pool as never));
    const { told } = await broken.play(TABLE);
    await vi.waitFor(() => expect(logged).toHaveBeenCalled());
    pool.left = Infinity;
    await broken.round(2);
    await pool.end();

    expect(logged.mock.calls).toEqual([["[rating] a game waits: Error"]]);
    logged.mockRestore();
    expect((await onlineOf())[orderOf(told)[0]!]).toBe(6_000);
  });
});
