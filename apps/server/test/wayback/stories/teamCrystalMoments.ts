import { TEAM_CONFIG } from "@domino-poker/shared";
import { expect } from "vitest";

import { closeBooks, crystalOf, invest } from "../crystal.js";
import { DAY_MS, haveFinished, purse } from "../friends.js";
import type { Account, Server } from "../server.js";
import { story } from "../story.js";
import { daysGoBy, daysOfPlay, expectCoinsToAddUp, foundTeam, letIn, playGame, prepare, press, refusalsOf, withAllOn, type Team } from "../teams.js";

const { disbandDays, requestDays } = TEAM_CONFIG;

export default story("the crystal at a bad moment: in the middle of a day, just after midnight, and as the team closes", async function* (live, rows) {
  const [ann, cat, eva] = [await live.register("ann"), await live.register("cat"), await live.register("eva")];

  const next = yield;
  const [ben, dan, fay, gus, hal, ivy] = [await next.register("ben"), await next.register("dan"), await next.register("fay"), await next.register("gus"), await next.register("hal"), await next.register("ivy")];
  /** A team with a crystal of level 1 and the days on which its leader has played. */
  const withCrystal = async (signs: readonly [string, string], leader: Account, mate: Account, coins: number, days: number): Promise<Team> => {
    await prepare(next, rows, leader, coins);
    const team = await foundTeam(next, rows, signs, leader, [mate]);
    await invest(next, leader, team, coins);
    await daysOfPlay(rows, days, team, [leader, mate], [leader]);
    await closeBooks(next, team, leader, mate);
    return team;
  };
  // One for which the return comes in the middle of a day. Level 2 waits for its third day.
  const noon = await withCrystal(["Half Past", "HALF"], ann, ben, 3_000_000, 2);
  const { paid } = await crystalOf(next, ann);
  expect(paid).toMatchObject({ income: 4_600, own: 600, isSeen: false });
  for (const seen of [{ level: 1 }, { day: paid!.day }]) await press(next, ann, noon, "seen", seen);
  await playGame(next, rows, ann);
  // One whose last day comes under the live release, and one whose last day comes after it.
  const gone = await withCrystal(["Gone Meanwhile", "GONE"], cat, dan, 1_000_000, 1);
  const ends = await withCrystal(["Last Days", "LAST"], eva, fay, 1_000_000, 1);
  for (const [leader, team] of [[cat, gone], [eva, ends]] as const) await press(next, leader, team, "disband", { on: true });

  const liveAgain = yield;
  await playGame(liveAgain, rows, ben);
  await daysGoBy(rows, disbandDays, [gone], [cat, dan]);
  // All days of the other team but the last. On two of them both have played.
  await daysOfPlay(rows, 2, ends, [eva, fay], [eva, fay]);
  await daysGoBy(rows, disbandDays - 3, [ends], [eva, fay]);
  const endOf = async ({ id }: Team) => (await rows<{ bank: number; closed: boolean }>("SELECT bank::integer, closed_at IS NOT NULL AS closed FROM teams WHERE id = $1", [id]))[0];
  await withAllOn(liveAgain, rows, async () => {
    await closeBooks(liveAgain, ends, eva, fay);
    await liveAgain.restart();
    await expect.poll(() => endOf(gone), { message: `the end of ${gone.name}`, timeout: 100_000 }).toEqual({ bank: 0, closed: true });
  });
  const pursesOf = (server: Server, ...people: readonly Account[]) => Promise.all(people.map((who) => purse(server, who)));
  const shared = await pursesOf(liveAgain, cat, dan);

  const nextAgain = yield;
  // The same day goes on: what was seen of it is seen, and whoever has played on it under any release has played.
  expect(await crystalOf(nextAgain, ann)).toMatchObject({ level: 1, bank: 9_200, playedDays: 2, knownLevel: 1, paid: { ...paid, isSeen: true } });
  await press(nextAgain, gus, noon, "apply");
  await letIn(nextAgain, ann, noon, gus);
  await playGame(nextAgain, rows, gus);
  await press(nextAgain, hal, noon, "apply");
  await letIn(nextAgain, ann, noon, hal);
  expect((await crystalOf(nextAgain, ann)).playedToday).toEqual([ann.name, ben.name, gus.name]);

  // That an application falls due will show that a round has been.
  await press(nextAgain, ivy, ends, "apply");
  await rows("UPDATE team_applications SET created_at = created_at - $2 WHERE team_id = $1", [ends.id, (requestDays + 1) * DAY_MS]);
  await daysGoBy(rows, 1, [noon], [ann, ben, gus, hal]);
  const midnight = Math.floor(Date.now() / DAY_MS) * DAY_MS;
  const closed = { level: 2, bank: 9_200 + 6_400, invested: 3_000_001, playedDays: 3, knownLevel: 1, paid: { income: 6_400, own: 600, isSeen: false } };
  const before = await pursesOf(nextAgain, eva, fay);
  // It starts once more, half a minute after midnight.
  await nextAgain.restart(midnight + 30_000);
  try {
    // The result of a game may still come, so the first round leaves the day open.
    await expect.poll(() => refusalsOf(nextAgain, ivy), { message: "the end of the first round", timeout: 100_000 }).toEqual([ends.name]);
    expect(await crystalOf(nextAgain, ann)).toMatchObject({ level: 1, bank: 9_200, playedDays: 2, paid: null });
    // Now it comes. Coins that are given before the next round close the day, by the level from before them.
    await haveFinished(rows, hal, [{ mode: "mp", difficulty: null, daysAgo: (Date.now() - midnight + 10_000) / DAY_MS }]);
    await prepare(nextAgain, rows, ben, 1);
    await invest(nextAgain, ben, noon, 1);
    expect(await crystalOf(nextAgain, ann)).toMatchObject(closed);
    // The last day of the other team has come as well.
    await daysGoBy(rows, 1, [ends], [eva, fay]);
  } finally {
    await nextAgain.restart();
  }

  // What its crystal owes is in the bank before that is shared.
  await expect.poll(() => endOf(ends), { message: `the end of ${ends.name}`, timeout: 100_000 }).toEqual({ bank: 0, closed: true });
  expect(await pursesOf(nextAgain, eva, fay), "the purses of eva and fay").toEqual(before.map((coins) => coins + (4_600 + 2 * 5_200) / 2));
  expect(await crystalOf(nextAgain, ann), "in the middle of the day").toMatchObject(closed);
  // Of a team that is closed nothing comes any more, and its crystal has kept what it had.
  expect(await pursesOf(nextAgain, cat, dan), "the purses of cat and dan").toEqual(shared);
  expect(await endOf(gone)).toEqual({ bank: 0, closed: true });
  await expect(invest(nextAgain, cat, gone, 1)).rejects.toThrow('409 {"error":"not_member"}');
  await expectCoinsToAddUp(rows);
});
