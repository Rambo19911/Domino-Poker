import { league, STARTING_COINS } from "@domino-poker/shared";
import { afterAll, beforeAll, describe, expect, inject, it } from "vitest";

import { HALF, playToday, sameGame, type DayAtTheTable } from "../league/leaguePage.js";
import { dayName, momentOf } from "../league/leagueWorld.js";
import { startDatabase, type Database } from "./database.js";
import { open, purse, waiting } from "./friends.js";
import { startServer, type Account, type Server } from "./server.js";
import { expectCoinsToAddUp, playGame } from "./teams.js";

/**
 * The weekly league while the releases take turns. The stories share a server and the time of this computer, and the league
 * asks for weeks of its own: so this one has a database to itself, and each server is told what moment it is. The new one
 * lives by the clock of the league's own tests (`movedClock.mjs`), where a game takes seconds.
 */

type Mine = Extract<league.MyLeague, { readonly status: "open" }>;

const [live, next] = [inject("live"), inject("next")];
const settings: Record<string, string> = { LEAGUE_BROKEN_DAY: "none", LEAGUE_REAL_DAY: "none" };
const withLeague = { ...next, preload: new URL("../league/movedClock.mjs", import.meta.url).href, settings };
const SOON = { timeout: 60_000, interval: 50 };

let database: Database;
beforeAll(async () => {
  database = await startDatabase();
});
afterAll(() => database?.stop());

/** One release has the database from this moment until `deeds` are done. It meets no error meanwhile. */
async function turn(release: typeof live | typeof withLeague, [day, hour]: readonly [day: number, hour: number], deeds: (server: Server) => Promise<void>): Promise<void> {
  const at = momentOf(day, hour);
  settings.LEAGUE_MOMENT = String(at);
  const server = await startServer(release, database.url, undefined, release === withLeague ? undefined : at);
  try {
    await deeds(server);
  } finally {
    await server.stop();
  }
  expect(server.errors(), `the errors of ${release.name} on day ${day}`).toBe("");
}

/** What the league's window shows, once the weeks before are counted and their prizes laid ready. */
async function mine(server: Server, who: Account): Promise<Mine> {
  let seen: league.MyLeague | undefined;
  await expect.poll(async () => (seen = await server.ask<league.MyLeague>(who, "/league/me")).status, { message: `the league of ${who.name}`, ...SOON }).toBe("open");
  await expect.poll(() => database.rows("SELECT week FROM league_entries WHERE reward > 0 AND paid_at IS NULL"), SOON).toEqual([]);
  return seen as Mine;
}

const prizesOf = async (server: Server, who: Account): Promise<readonly number[]> => (await waiting(server, who)).flatMap(({ why, coins }) => (why.of === "leagueWeek" ? [coins] : []));
/** An equal part for one day of five, on the first level. */
const ONE_DAY = league.rewardOf(1, 1);

describe(`the weekly league between ${live.name} and ${next.name}`, () => {
  it("pays each prize once, goes on with a game, and lets nobody fall for a week that ended without it", async () => {
    const people: Account[] = [];
    // Thursday of the first week.
    await turn(live, [3, 8], async (server) => {
      for (const name of ["ann", "ben", "cat"]) people.push(await server.register(name));
    });
    const [ann, ben, cat] = people as [Account, Account, Account];
    const books = () => Promise.all(["league_weeks ORDER BY week", "league_entries ORDER BY week, user_id", "league_players ORDER BY user_id", "rating_weeks ORDER BY user_id, week", "coin_ledger ORDER BY user_id, ref, reason", "parcels ORDER BY user_id, ref"].map((table) => database.rows(`SELECT * FROM ${table}`)));

    let half: DayAtTheTable;
    let bens = STARTING_COINS;
    let gift: Awaited<ReturnType<typeof waiting>>[number] | undefined;
    await turn(withLeague, [3, 10], async (server) => {
      // Cat stands higher than where one can not fall from.
      await database.rows("INSERT INTO league_players (user_id, level, best_level, updated_at) SELECT id, 5, 5, 1 FROM users WHERE username = $1", [cat.name]);
      for (const who of [ann, ben]) expect((await playToday(server, who)).points, who.name).toEqual(expect.any(Number));
      server.tell({ moment: momentOf(7, 0.01) });
      expect((await mine(server, ann)).closed?.result).toMatchObject({ week: dayName(0), prize: { done: 1, earned: ONE_DAY } });
      // Cat was away in a week that could be played.
      expect((await mine(server, cat)).level).toBe(4);
      // Ben opens his gift, and that of Ann waits.
      expect([await prizesOf(server, ann), await prizesOf(server, ben)]).toEqual([[ONE_DAY], [ONE_DAY]]);
      gift = (await waiting(server, ben)).find(({ why }) => why.of === "leagueWeek");
      expect(await open(server, ben, gift)).toEqual({ awarded: ONE_DAY, balance: (bens += ONE_DAY) });
      // Wednesday of the second week. Ben plays, and Ann is in the middle of her game when the server is stopped.
      server.tell({ moment: momentOf(9, 10) });
      expect((await playToday(server, ben)).points).toEqual(expect.any(Number));
      half = await playToday(server, ann, { until: HALF });
    });

    await turn(live, [9, 14], async (server) => {
      expect([await purse(server, ann), await purse(server, ben), await purse(server, cat)]).toEqual([STARTING_COINS, bens, STARTING_COINS]);
      // A gift this release has no words for is no error here, and the purse it will go into moves on.
      for (const who of [ann, cat]) await waiting(server, who);
      bens = await playGame(server, database.rows, ben);
    });

    await turn(withLeague, [9, 20], async (server) => {
      const { first, points } = await playToday(server, ann);
      expect(sameGame(first), "the game of ann goes on").toEqual(sameGame(half.last));
      expect(points).toEqual(expect.any(Number));
      expect(await open(server, ben, gift), "ben's gift, opened again").toEqual({ awarded: 0, balance: bens });
      expect([await prizesOf(server, ann), await prizesOf(server, ben)]).toEqual([[ONE_DAY], []]);
      expect((await mine(server, cat)).level).toBe(4);
    });

    // The live release is there from Thursday until Tuesday: the week ends, and nobody closes it.
    await turn(live, [10, 9], (server) => server.restart(momentOf(15, 9)));

    let levels: readonly number[] = [];
    await turn(withLeague, [15, 12], async (server) => {
      const [anns, benn, cats] = [await mine(server, ann), await mine(server, ben), await mine(server, cat)];
      // One lucky game can be enough to go up, and a higher level has a larger prize.
      const [annsPrize, bensPrize] = [anns, benn].map(({ closed }) => league.rewardOf(closed!.result!.level, 1)) as [number, number];
      for (const [{ closed }, earned] of [[anns, annsPrize], [benn, bensPrize]] as const) expect(closed?.result).toMatchObject({ week: dayName(7), prize: { done: 1, earned } });
      // Not even who has played no game of it, and nobody is told of an absence.
      expect([anns, benn].map(({ closed }) => closed!.result!.outcome)).not.toContain("down");
      expect(cats).toMatchObject({ level: 4 });
      levels = [anns.level, benn.level, cats.level];
      expect([await prizesOf(server, ann), await prizesOf(server, ben)]).toEqual([[ONE_DAY, annsPrize], [bensPrize]]);

      const before = await books();
      settings.LEAGUE_MOMENT = String(momentOf(15, 13));
      await server.restart();
      expect([(await mine(server, ann)).level, (await mine(server, ben)).level, (await mine(server, cat)).level]).toEqual(levels);
      expect(await books(), "after another start").toEqual(before);

      for (const box of await waiting(server, ann)) if (box.why.of === "leagueWeek") await open(server, ann, box);
      expect(await purse(server, ann)).toBe(STARTING_COINS + ONE_DAY + annsPrize);
    });
    expect(await database.rows("SELECT week, state, absent_fall::integer FROM league_weeks ORDER BY week")).toEqual([
      { week: dayName(0), state: "closed", absent_fall: 1 },
      { week: dayName(7), state: "closed", absent_fall: 0 },
      { week: dayName(14), state: "open", absent_fall: 1 }
    ]);
    await expectCoinsToAddUp(database.rows);
  });
});
