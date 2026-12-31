import { INVITE_COINS, STARTING_COINS, type FriendLists, type league, type Parcels, type recentReviewsWithLeagueSchema } from "@domino-poker/shared";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { z } from "zod";

import { describeIfPostgres } from "../cup/pgSchema.js";
import { adminOf } from "../wayback/admin.js";
import type { Account } from "../wayback/server.js";
import { HALF, sameGame, type LeagueView } from "./leaguePage.js";
import { dayName } from "./leagueWorld.js";
import { WeeksWorld, type OwnLeague } from "./weeksWorld.js";

vi.setConfig({ testTimeout: 600_000, hookTimeout: 180_000 });

/**
 * Eight weeks of the league on the whole server, as thirty players see them. What is expected is worked out here from the rules
 * in the league's window (`leagueRules` in the web client), and from nothing the server's own rules are made of.
 */

/** `x` plays; `h` plays half of the game and never comes back to it; `o` only opens it; `r` breaks off, and goes on after the server was started again; `m` plays on over midnight. */
type Week = string;
interface Player {
  readonly level: number;
  readonly weeks: readonly [Week, Week];
  readonly bid?: number;
}

/** The first 25 come at once, and are a group. */
const PLAYERS: Readonly<Record<string, Player>> = {
  top: { level: 9, weeks: ["xxxxxxx", "xxxxxxx"] },
  five: { level: 1, weeks: ["xxxxx..", "xx..xxx"] },
  two: { level: 3, weeks: ["xx.....", ".....xx"] },
  // On fewer days than the best of their group: two on the fifth place would leave nobody on the sixth, who must not go up.
  "twin-a": { level: 2, weeks: ["xxxx...", "xxxxx.."], bid: 1 },
  "twin-b": { level: 2, weeks: ["xxxx...", "xxxxx.."], bid: 1 },
  once: { level: 8, weeks: ["x......", "......."] },
  half: { level: 4, weeks: ["h.h.h..", "x......"] },
  midnight: { level: 3, weeks: ["xxm....", "xxxx..."] },
  opens: { level: 6, weeks: ["o......", "......."] },
  back: { level: 7, weeks: ["xxx.xx.", "x......"] },
  again: { level: 5, weeks: ["xxxrx..", "xrx...."] },
  ...Object.fromEntries([1, 1, 1, 1, 2, 2, 2, 3, 3, 4, 5, 6, 7, 8].map((level, nr) => [`mate-${nr}`, { level, weeks: ["xxxxxxx".slice(nr % 7).padEnd(7, ".").replace(/^\./u, "x"), "xxxx...".slice(nr % 4).padEnd(7, "x")], bid: nr % 4 }])),
  // These come later, and are the second group.
  "late-1": { level: 1, weeks: [".xxxxxx", "xxxxxxx"] },
  "late-2": { level: 2, weeks: ["..x....", "x......"], bid: 3 },
  "late-3": { level: 6, weeks: [".xxxxx.", ".x.x.x."] },
  highest: { level: 10, weeks: ["...x...", "xxxxxx."] },
  // And these do not come at all.
  none: { level: 5, weeks: [".......", "......."] },
  low: { level: 2, weeks: [".......", "......."] }
};
const [BROKEN_DAY, REAL_DAY] = [2, 14];

let world: WeeksWorld;
const accounts = new Map<string, Account>();
const names = Object.keys(PLAYERS);
const accountOf = (name: string): Account => accounts.get(name)!;
const keyOf = async (name: string): Promise<string> => (await world.rows<{ public_key: string }>("SELECT public_key FROM users WHERE username = $1", [accountOf(name).name]))[0]!.public_key;
/** By the name of the account, which has a number after that of the player. */
const playerOf = (account: string): string => account.replace(/-\d+$/u, "");
const all = async <T>(of: readonly string[], ask: (name: string) => Promise<T>): Promise<ReadonlyMap<string, T>> => new Map(await Promise.all(of.map(async (name) => [name, await ask(name)] as const)));

/** What the rules make of a week, from what everybody saw on its last evening. */
interface Expected {
  readonly level: number;
  readonly place: number;
  readonly people: number;
  readonly prize: number;
}
/** Weeks in a row in which somebody finished no game. */
const away = new Map<string, number>();

function afterWeek(name: string, evening: ReadonlyMap<string, OwnLeague>, groups: readonly (readonly string[])[], isPlayable: boolean): Expected {
  const { level, points, up, stay, days } = evening.get(name)!;
  const finished = days.filter(({ state }) => state === "counted").length;
  const mates = groups.find((group) => group.includes(name)) ?? [];
  const pointsOf = (mate: string): number => evening.get(mate)!.points;
  const hasEnough = (mate: string): boolean => pointsOf(mate) >= (evening.get(mate)!.up?.at ?? Infinity);
  // "In a group of 20 or more, only the best 5 of those with enough points go up; equal points share a place."
  const better = mates.filter((mate) => hasEnough(mate) && pointsOf(mate) > points).length;
  const rises = up !== null && mates.length > 0 && points >= up.at && (mates.length < 20 || better < 5);
  // "One absence, together with the week of your return, costs at most 2 levels." "... could not be played moves nobody down."
  const falls = isPlayable && stay !== null && points < stay.at && away.get(name)! < 2;
  if (finished > 0) away.set(name, 0);
  else if (isPlayable) away.set(name, away.get(name)! + 1);
  return {
    level: level + Number(rises) - Number(falls),
    place: 1 + mates.filter((mate) => pointsOf(mate) > points).length,
    people: mates.length,
    // "An equal part of the prize for each day's game you finished, and the whole prize for 5 days."
    prize: (5_000 * level * Math.min(finished, 5)) / 5
  };
}

/** Who has ever had a place in a group. The others are on their level by the hand of this test alone. */
const known = new Set<string>();
/** Who has not looked at the league for weeks: what has happened meanwhile is told all at once when they do. */
const absent = new Set<string>();
const coins = new Map<string, number>();
const ratings = new Map<string, number>();
const books = async (): Promise<unknown> =>
  Promise.all(
    ["league_weeks ORDER BY week", "league_entries ORDER BY week, user_id", "league_players ORDER BY user_id", "rating_weeks ORDER BY user_id, week", "parcels ORDER BY user_id, ref", "coin_ledger ORDER BY user_id, ref, reason", "coin_balances ORDER BY user_id"].map((table) => world.rows(`SELECT * FROM ${table}`))
  );

/** The groups of the week, as those who are in them see them. */
async function groupsOf(evening: ReadonlyMap<string, OwnLeague>): Promise<readonly (readonly string[])[]> {
  const seen = await all(names.filter((name) => evening.get(name)!.standing !== null), async (name) => [...(await world.group(accountOf(name))).keys()].map(playerOf).sort());
  for (const [name, group] of seen) for (const mate of group) expect(seen.get(mate), `the group of ${name} and ${mate}`).toEqual(group);
  return [...new Map([...seen.values()].map((group) => [group.join(), group])).values()];
}

/** The week ends at midnight, or as `end` says, and everybody finds what the rules say. */
async function endWeek(nr: number, { isPlayable = true, end = async () => world.goTo(nr * 7 + 7, 0.01) } = {}): Promise<ReadonlyMap<string, OwnLeague>> {
  const week = dayName(nr * 7);
  const evening = await all(names, (name) => world.mine(accountOf(name)));
  const groups = await groupsOf(evening);
  const expected = new Map(names.map((name) => [name, afterWeek(name, evening, groups, isPlayable)]));
  await end();
  const morning = await all(names, (name) => world.mine(accountOf(name)));
  await expect.poll(async () => (await world.rows("SELECT 1 FROM league_entries WHERE reward > 0 AND paid_at IS NULL")).length, { timeout: 30_000 }).toBe(0);

  for (const name of names) {
    const [before, { level, place, people, prize }, now] = [evening.get(name)!, expected.get(name)!, morning.get(name)!];
    const what = `${name} after week ${nr}`;
    expect(now, what).toMatchObject({ week: dayName(nr * 7 + 7), level, bestLevel: Math.max(before.bestLevel, level), points: 0, standing: null });
    const box = (await world.prizes(accountOf(name))).get(week);
    expect(box?.coins ?? 0, `the gift of ${what}`).toBe(prize);
    if (people > 0) {
      known.add(name);
      // What the others had today is told once the own game of today is over.
      if (before.days[6]!.state === "counted") expect(before.standing, what).toEqual({ place, people });
      expect(before.prize.earned, what).toBe(prize);
      expect(now.closed?.result, what).toMatchObject({ week, level: before.level, newLevel: level, place, people, points: before.points, prize: before.prize });
    } else if (!absent.has(name)) {
      expect(now.closed, what).toEqual(level === before.level || !known.has(name) ? null : { week, result: null, away: { weeks: 1, from: before.level, to: level } });
    }
    if (box !== undefined) {
      const { balance } = await world.ask<{ balance: number }>(accountOf(name), "/parcels/open", { ref: box.ref });
      coins.set(name, coins.get(name)! + prize);
      expect(balance, `the purse of ${what}`).toBe(coins.get(name));
      expect(await world.ask(accountOf(name), "/parcels/open", { ref: box.ref }), `the gift of ${what}, opened again`).toEqual({ awarded: 0, balance });
    }
  }
  await lookAtRatings(evening, groups, isPlayable);
  // Seen on one device, it is seen on all.
  const seers = names.filter((name) => !absent.has(name));
  await all(seers, (name) => world.ask(accountOf(name), "/league/seen", { week }));
  for (const [name, { closed }] of await all(seers, (one) => world.mine(accountOf(one)))) expect(closed, name).toBeNull();
  return morning;
}

/** "Everybody starts with a rating of 1000 ... It moves by at most 40 in a week." What one wins others lose. */
async function lookAtRatings(evening: ReadonlyMap<string, OwnLeague>, groups: readonly (readonly string[])[], isPlayable: boolean): Promise<void> {
  const now = await all(names, async (name) => (await world.ask<league.LeaguePlayerCard>(accountOf(name), `/league/player/${await keyOf(name)}`)).rating?.now ?? 1_000);
  const moved = (name: string): number => now.get(name)! - ratings.get(name)!;
  for (const name of names) {
    const hasPlayed = evening.get(name)!.days.some(({ state }) => state === "counted");
    expect(Math.abs(moved(name)), `the rating of ${name}`).toBeLessThanOrEqual(isPlayable && hasPlayed ? 40 : 0);
  }
  for (const group of groups) expect(Math.abs(group.reduce((sum, name) => sum + moved(name), 0)), "what a group has won and lost").toBeLessThanOrEqual(group.length / 2);
  for (const [name, rating] of now) ratings.set(name, rating);
}

/** What waits for "top" because a friend plays. */
const giftsForFriend = async (): Promise<readonly number[]> => (await world.ask<Parcels>(accountOf("top"), "/parcels")).parcels.flatMap(({ why, coins: given }) => (why.of === "bonusCame" ? [given] : []));

/** A day on which `doing` says who does what. */
async function live(day: number, doing: (name: string) => string): Promise<void> {
  const whoDo = (what: string): readonly string[] => names.filter((name) => doing(name) === what);
  world.goTo(day, 1);
  const play = (name: string, until?: (view: LeagueView) => boolean) => world.play(accountOf(name), { bid: PLAYERS[name]!.bid ?? 2, ...(until === undefined ? {} : { until }) });
  const broken = await all([...whoDo("h"), ...whoDo("r"), ...whoDo("m")], (name) => play(name, HALF));
  await all(whoDo("o"), (name) => play(name, () => true));

  // Before their own game nobody can tell how the others have played, and not even from the sums.
  const [last, ...others] = whoDo("x");
  const played = await all(others, (name) => play(name));
  if (last !== undefined && day % 7 > 0) {
    for (const [name, { today, points }] of await world.group(accountOf(last))) {
      expect(["hidden", "notPlayed"], name).toContain(today.state);
      const own = await world.mine(accountOf(playerOf(name)));
      const before = own.days.reduce((sum, one) => sum + (one.state === "counted" && one.day < dayName(day) ? one.points : 0), 0);
      expect(points, `what ${last} sees of ${name}`).toBe(before);
    }
  }
  const views = new Map([...broken, ...played, ...(await all(last === undefined ? [] : [last], (name) => play(name)))]);
  for (const name of whoDo("x")) expect(views.get(name)!.points, `the points of ${name}`).toEqual(expect.any(Number));
  // "Everybody in your group gets the same tiles."
  const hands = new Map<string, Set<string>>();
  for (const [name, { first }] of views) {
    const group = [...(await world.group(accountOf(name))).keys()].sort().join();
    hands.set(group, (hands.get(group) ?? new Set()).add(JSON.stringify([...first.hand].map(({ side1, side2 }) => `${side1}${side2}`).sort())));
  }
  for (const seen of hands.values()) expect(seen.size).toBe(1);
  expect(new Set([...hands.values()].flatMap((seen) => [...seen])).size).toBe(hands.size);

  const goOn = whoDo("r");
  if (goOn.length > 0) await world.restart(day, 12);
  for (const name of goOn) {
    const { first, points } = await play(name);
    expect(sameGame(first), `the game of ${name} goes on`).toEqual(sameGame(broken.get(name)!.last));
    expect(points).toEqual(expect.any(Number));
  }

  // Not even to who has played, for the others are still to play the same tiles.
  world.goTo(day, 20);
  for (const name of [last, ...others].slice(0, 3)) if (name !== undefined) expect(await world.review(accountOf(name), day), `the review of ${name} on the same day`).toBeUndefined();
  for (const [name, { league: games }] of await all(names, (one) => world.ask<z.output<typeof recentReviewsWithLeagueSchema>>(accountOf(one), "/review/recent?league=1"))) {
    for (const game of games) expect(game.isDayOver, `the game of ${name} on ${game.day}, looked at on ${dayName(day)}`).toBe(game.day < dayName(day));
  }
  await world.expectNothingToldOfSecrets();

  for (const name of whoDo("m")) {
    const over = await play(name, (view) => {
      if (view.currentRound === 5) world.goTo(day + 1, 0.01);
      return false;
    });
    expect(over.points, `the game of ${name}, which midnight has ended`).toBeUndefined();
  }
}

describeIfPostgres("weeks of the league on the whole server (real PostgreSQL)", () => {
  beforeAll(async () => {
    world = await WeeksWorld.open({ brokenDay: BROKEN_DAY, realDay: REAL_DAY });
    // The link of "top" is there before the friend who comes by it.
    accounts.set("top", await world.server.register("top"));
    const { code } = await world.ask<FriendLists>(accountOf("top"), "/friends");
    for (const name of names.slice(1)) accounts.set(name, await world.server.register(name));
    await world.ask(accountOf("late-1"), "/friends/claim", { code });
    for (const [name, { level }] of Object.entries(PLAYERS)) {
      await world.rows("INSERT INTO league_players (user_id, level, best_level, updated_at) SELECT id, $2, $2, 1 FROM users WHERE username = $1", [accountOf(name).name, level]);
      away.set(name, 0);
      coins.set(name, STARTING_COINS);
      ratings.set(name, 1_000);
    }
  });
  afterAll(() => world?.close());

  it("two weeks with thirty players: the points, the levels, the gifts and the ratings are those of the rules", async () => {
    for (const week of [0, 1] as const) {
      for (let day = 0; day < 7; day += 1) {
        await live(week * 7 + day, (name) => PLAYERS[name]!.weeks[week][day]!);
        // The friend whom "top" has invited has just finished their fifth game, all of them in the league.
        if (week === 0 && day === 5) await expect.poll(giftsForFriend, { message: "the coins for a friend who plays", timeout: 20_000 }).toEqual([INVITE_COINS.inviter]);
      }
      const evening = await all(names, (name) => world.mine(accountOf(name)));
      if (week === 1) absent.add("back");
      const morning = await endWeek(week);
      const level = (name: string): number => morning.get(name)!.level;
      if (week === 0) {
        expect(evening.get("top")!.standing!.people).toBe(25);
        // Who has played over midnight, and who has left the game: neither has points for it.
        expect(evening.get("midnight")!.days[2]).toEqual({ day: dayName(2), state: "missed" });
        expect(evening.get("half")).toMatchObject({ points: 0, prize: { done: 0, earned: 0 } });
        // The process that computes was broken: the server's own bot has counted the day, and the page shows no sum.
        expect(evening.get("top")!.days[BROKEN_DAY]).toMatchObject({ state: "counted", sum: null });
        // Equal points, one place, and one fate.
        expect(evening.get("twin-a")!.standing).toEqual(evening.get("twin-b")!.standing);
        expect(level("twin-a")).toBe(level("twin-b"));
        // The first on the highest level, with the trophy as a gift.
        expect(morning.get("top")).toMatchObject({ level: 10, bestLevel: 10, up: null, closed: { result: { outcome: "up", topWeeks: 1 } } });
        expect((await world.ask<Parcels>(accountOf("top"), "/parcels")).parcels.map(({ item }) => item)).toContain("trophy.league-champion");
        // Enough points, but five others had more.
        expect([...morning.values()].filter(({ closed }) => closed?.result?.outcome === "heldBack").length).toBeGreaterThan(0);
        for (const [name, before] of [["once", 8], ["half", 4], ["opens", 6], ["none", 5]] as const) expect(level(name), name).toBe(before - 1);
        expect([level("low"), coins.get("none")]).toEqual([2, STARTING_COINS]);
      }
      if (week === 1) expect([level("once"), level("none"), level("opens")]).toEqual([6, 3, 4]);

      // The server starts again on the same Monday, and finds nothing to do.
      const before = await books();
      await world.restart(week * 7 + 7, 0.5);
      await world.mine(accountOf("top"));
      expect(await books()).toEqual(before);
    }
  });

  it("a guest sees the level on a player's card, and the rating of who does not keep it private", async () => {
    await world.server.ask(accountOf("two"), "/profile/me", { publicStats: false, showcase: null }, "PUT");
    const seenByGuest = async (name: string) => world.server.send<league.LeaguePlayerCard>({}, `/league/player/${await keyOf(name)}`);
    expect(await seenByGuest("top")).toEqual({ league: { level: 10, bestLevel: 10 }, rating: { now: ratings.get("top"), weeks: [expect.anything(), expect.anything()] } });
    expect(await seenByGuest("two")).toEqual({ league: { level: expect.any(Number), bestLevel: expect.any(Number) }, rating: null });
    expect(await world.ask(accountOf("two"), `/league/player/${await keyOf("two")}`)).toMatchObject({ rating: { now: ratings.get("two") } });
  });

  it("who comes back after three weeks has lost two levels, and the week of the return costs no other", async () => {
    const before = (await world.mine(accountOf("back"))).level;
    for (const week of [2, 3, 4]) {
      await live(week * 7, (name) => (name === "five" ? "x" : "."));
      // Away for one week, and with few points in the week of the return: that is two levels too.
      if (week === 2) await live(15, (name) => (name === "once" ? "x" : "."));
      const morning = await endWeek(week);
      if (week === 2) expect(morning.get("once")!.level).toBe(5);
    }
    // A session lasts thirty days.
    for (const name of names) accounts.set(name, await world.server.signIn(accountOf(name)));
    expect(await world.mine(accountOf("back"))).toMatchObject({ level: before - 2, closed: { result: { week: dayName(7) }, away: { weeks: 3, from: before, to: before - 2 } } });
    absent.clear();
    await world.ask(accountOf("back"), "/league/seen", { week: dayName(28) });

    await live(35, (name) => (["five", "back"].includes(name) ? "x" : "."));
    const morning = await endWeek(5);
    expect(morning.get("back")!.level).toBe(before - 2);
  });

  it("nobody falls for a week in which the league was off, or which the server did not see the end of", async () => {
    await live(42, (name) => (["five", "back"].includes(name) ? "x" : "."));
    const admin = await adminOf(world.server, world.rows, (await world.mine(accountOf("top"))).serverNow);
    await admin.turn("league", false);
    expect((await world.mine(accountOf("top"))).days[0]!.state).toBe("off");
    await admin.turn("league", true);
    await endWeek(6, { isPlayable: false });

    await live(49, (name) => (["five", "back"].includes(name) ? "x" : "."));
    await endWeek(7, { isPlayable: false, end: () => world.restart(57, 12) });
  });

  it("the coins of the ledger, the gifts and the purses add up, and the server has met no error", async () => {
    const paid = await world.rows<{ username: string; balance: number; earned: number }>(
      `SELECT u.username, b.balance, SUM(l.delta)::integer AS earned FROM users u JOIN coin_balances b ON b.user_id = u.id JOIN coin_ledger l ON l.user_id = u.id GROUP BY u.id, b.balance`
    );
    expect(Object.fromEntries(paid.map(({ username, balance }) => [playerOf(username), balance]))).toEqual(Object.fromEntries(coins));
    for (const { username, balance, earned } of paid) expect(earned, username).toBe(balance);
    // One gift for each prize, and one row of the ledger for each gift.
    const prizes = await world.rows(`
      SELECT e.week, e.reward, p.coins, l.delta FROM (SELECT * FROM league_entries WHERE reward > 0) e
        FULL JOIN (SELECT * FROM parcels WHERE reason = 'league_reward') p ON p.user_id = e.user_id AND p.ref = 'league:' || e.week
        FULL JOIN (SELECT * FROM coin_ledger WHERE reason = 'league_reward') l ON l.user_id = p.user_id AND l.ref = p.ref
       WHERE e.reward IS DISTINCT FROM p.coins OR p.coins IS DISTINCT FROM l.delta`);
    expect(prizes).toEqual([]);
    const isExpected = (line: string): boolean => line === "" || (line.startsWith("[compute] strongBot ") && line.includes(`${dayName(BROKEN_DAY)}/`));
    expect(world.server.errors().split("\n").filter((line) => !isExpected(line))).toEqual([]);
  });
});
