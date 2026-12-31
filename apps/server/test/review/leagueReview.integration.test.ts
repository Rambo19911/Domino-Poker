import type { AddressInfo } from "node:net";

import { league, type MatchReview } from "@domino-poker/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { AnalystWeekService } from "../../src/analyst/AnalystWeekService.js";
import { createHealthHttpServer, type ApiHandler } from "../../src/httpServer.js";
import { createLeagueHandler } from "../../src/league/leagueRoutes.js";
import { mountLeague, type LeagueModule } from "../../src/league/mountLeague.js";
import { createReviewHandler } from "../../src/review/reviewRoutes.js";
import { ReviewService } from "../../src/review/ReviewService.js";
import type { PostgresStorage } from "../../src/storage/PostgresStorage.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { VerdictStore } from "../../src/storage/VerdictStore.js";
import { FakeClock } from "../cup/fakeClock.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { dayName, LeagueWorld, on } from "../league/leagueWorld.js";
import { PACE } from "../league/tableWorld.js";
import { endingAt, playLeagueGame, type PlayedLeagueGame } from "./leagueGame.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const DAY_MS = 86_400_000;
const TODAY = 2;
const MIDNIGHT = on(TODAY) - (on(TODAY) % DAY_MS) + DAY_MS;
const ENDED = MIDNIGHT - 5_000;
const auth = { resolveToken: async (token: string) => ({ id: token, username: token.toUpperCase() }) as never };

interface Answer {
  readonly status: number;
  readonly text: string;
}
type Ask = (who: string, address: string) => Promise<Answer>;

async function serve(apiHandlers: readonly ApiHandler[]): Promise<{ readonly ask: Ask; readonly close: () => void }> {
  const server = createHealthHttpServer({ apiHandlers });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const ask: Ask = async (who, address) => {
    const response = await fetch(`http://127.0.0.1:${port}${address}`, { headers: { authorization: `Bearer ${who}` } });
    return { status: response.status, text: await response.text() };
  };
  return { ask, close: () => void server.close() };
}

const rankingIn = (storage: PostgresStorage | SqliteStorage, clock: () => number) => new AnalystWeekService({ store: new VerdictStore(storage), db: storage, size: 100, isOn: () => true, clock });
const NOT_FOUND = { status: 404, text: '{"error":"not_found"}' };
const reviewOf = (day: number): string => `/review/league/${dayName(day)}`;

/** Ann has finished her game of today five seconds before midnight. Bob, in the same group, is in the middle of his. */
describeIfPostgres("a league game and its review, by the clock of the server (real PostgreSQL)", () => {
  let world: LeagueWorld;
  let time: FakeClock;
  let mounted: LeagueModule;
  let site: Awaited<ReturnType<typeof serve>>;
  let game: PlayedLeagueGame;

  beforeAll(async () => {
    world = await LeagueWorld.open();
    await world.accounts(["ann", "bob"]);
    const [store] = world.stores;
    const { groupId } = await world.placeOf("ann", on(TODAY));
    expect(await world.placeOf("bob", on(TODAY))).toMatchObject({ groupId });
    // The same tiles in every run: the person at the table always presses the same backs, which not every deal leaves there.
    await world.rows("UPDATE league_groups SET seed = $1", ["5eed".repeat(16)]);
    const day = await store.openDay(groupId, dayName(TODAY));
    await store.openRun({ userId: "ann", day: day.day, groupId, lightning: true, eye: true, startedAt: on(TODAY) });
    await store.openRun({ userId: "bob", day: day.day, groupId, lightning: false, eye: false, startedAt: on(TODAY) });
    game = await playLeagueGame(endingAt({ load: async () => (await store.runOn("ann", day.day))!, saveRun: (save) => store.saveRun(save) }, ENDED), day);

    time = new FakeClock(MIDNIGHT - 1_000);
    mounted = mountLeague({ databaseUrl: world.url, clock: time.now, createScheduler: time.createScheduler, pace: PACE, botsWait: () => undefined })!;
    const common = { auth, webOrigins: [], clock: time.now, dev: false };
    const reviews = new ReviewService({ store: world.storage, waitMs: 0, log: () => undefined });
    site = await serve([createLeagueHandler({ ...common, pages: mounted.pages, trustProxy: true }), createReviewHandler({ ...common, reviews, ranking: rankingIn(world.storage, time.now), league: mounted.reviews, trustProxy: true })]);
  });
  afterAll(async () => {
    site.close();
    await mounted.stop();
    await world.close();
  });

  /** All that an account can ask of the league and of its games. */
  const everything = async (who: string): Promise<readonly Answer[]> => {
    const keys = (await world.rows("SELECT public_key FROM users")).map(({ public_key: key }) => `/league/player/${String(key)}`);
    const day = dayName(TODAY);
    const guesses = [day, `league:${day}`, `league/${day}`, `league/${day}/`, `league/${day}?league=1`, `league%2F${day}`, "league", "league/", "league/today"];
    const addresses = ["/league/me", "/league/group", ...keys, "/review/recent", "/review/recent?league=1", "/review/week?of=this", "/review/week?of=last", ...guesses.map((guess) => `/review/${guess}`)];
    return Promise.all(addresses.map((address) => site.ask(who, address)));
  };

  it("a second before midnight nobody gets anything of it by any address, and she neither", async () => {
    expect(await site.ask("ann", reviewOf(TODAY))).toEqual(NOT_FOUND);
    const secrets = (await world.rows("SELECT seed AS secret FROM league_groups UNION ALL SELECT seed FROM league_days UNION ALL SELECT dealers FROM league_days")).map(({ secret }) => String(secret));
    expect(secrets).toHaveLength(3);
    for (const who of ["ann", "bob"]) {
      for (const { text } of await everything(who)) {
        expect(text).not.toMatch(/"(?:side1|hand|plays|decisions|dealers|seed)"/u);
        for (const secret of secrets) expect(text).not.toContain(secret);
      }
    }
    expect(JSON.parse((await site.ask("ann", "/review/recent?league=1")).text)).toEqual({
      games: [],
      league: [{ day: dayName(TODAY), finishedAt: ENDED, rounds: 7, points: game.run.points, isDayOver: false }]
    });
  });

  it("a second after midnight she gets it as she played it, and nobody else does", async () => {
    time.advance(2_000);
    const { status, text } = await site.ask("ann", reviewOf(TODAY));
    expect(status).toBe(200);
    const review = JSON.parse(text) as MatchReview;
    expect(review).toMatchObject({ rounds: 7, seat: 0, names: ["ANN", null, null, null] });
    expect(review.playedRounds!.map(({ plays }) => plays.length)).toEqual([28, 28, 28, 28, 28, 28, 28]);
    expect(JSON.parse((await site.ask("ann", "/review/recent?league=1")).text)).toMatchObject({ league: [{ day: dayName(TODAY), isDayOver: true }] });
    for (const address of [`${reviewOf(TODAY)}0`, `${reviewOf(TODAY)}/`, "/review/league/2027-01-13"]) expect(await site.ask("ann", address)).toEqual(NOT_FOUND);
    // Bob's game was not finished in time.
    expect(await world.stores[0].pastGame("bob", dayName(TODAY), time.now())).toBeUndefined();
    expect(await site.ask("bob", reviewOf(TODAY))).toEqual(NOT_FOUND);
    expect(JSON.parse((await site.ask("bob", "/review/recent?league=1")).text)).toEqual({ games: [], league: [] });
    // Of the day that has begun there is nothing yet.
    expect(await site.ask("ann", reviewOf(TODAY + 1))).toEqual(NOT_FOUND);
    const kept = (await world.rows("SELECT id AS secret FROM league_groups UNION ALL SELECT seed FROM league_groups UNION ALL SELECT seed FROM league_days")).map(({ secret }) => String(secret));
    for (const secret of ["ann", ...kept]) expect(text).not.toContain(secret);
  });

  it("lists the five latest that were finished", async () => {
    await world.accounts(["eve"]);
    for (const day of [0, 1, 3, 4, 5, 6]) await world.play("eve", day, 10 * day - 5);
    await world.start("eve", 2);
    expect(await world.stores[1].finishedRuns("eve", 5)).toEqual([6, 5, 4, 3, 1].map((day) => ({ day: dayName(day), points: 10 * day - 5, finishedAt: on(day) + 1 })));
  });

  it("a page from before the league is never told of it", async () => {
    for (const address of ["/review/recent", "/review/recent?league=0", "/review/recent?leagues=1"]) expect(await site.ask("ann", address)).toEqual({ status: 200, text: '{"games":[]}' });
  });
});

describe("a server without the league (SQLite)", () => {
  it("has no game of it, whatever is asked", async () => {
    const storage = new SqliteStorage({ filename: ":memory:" });
    const reviews = new ReviewService({ store: storage, waitMs: 0, log: () => undefined });
    const site = await serve([createReviewHandler({ auth, reviews, ranking: rankingIn(storage, () => MIDNIGHT), league: undefined, webOrigins: [], clock: () => MIDNIGHT, dev: false, trustProxy: true })]);
    expect(await site.ask("ann", "/review/recent?league=1")).toEqual({ status: 200, text: '{"games":[],"league":[]}' });
    expect(await site.ask("ann", "/review/recent")).toEqual({ status: 200, text: '{"games":[]}' });
    expect(await site.ask("ann", `/review/league/${league.dayOf(on(0))}`)).toEqual(NOT_FOUND);
    site.close();
    await storage.close();
  });
});
