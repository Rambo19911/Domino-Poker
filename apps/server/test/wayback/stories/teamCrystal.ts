import { expect } from "vitest";

import { adminOf } from "../admin.js";
import { closeBooks, crystalOf, giftOf, giftsOf, invest, keeps } from "../crystal.js";
import { open, purse } from "../friends.js";
import type { Account, Server } from "../server.js";
import { story } from "../story.js";
import { daysGoBy, daysOfPlay, expectCoinsToAddUp, foundTeam, keyOf, letIn, newPress, playGame, prepare, press, withAllOn } from "../teams.js";

export default story("the crystal of a team: its coins, its level, what it gives back, and two days under the live release", async function* (live, rows) {
  const [ann, ben] = [await live.register("ann"), await live.register("ben")];

  const next = yield;
  const [cat, dan, eva, fay] = [await next.register("cat"), await next.register("dan"), await next.register("eva"), await next.register("fay")];
  const people = [ann, ben, cat, dan, eva, fay];
  for (const [who, coins] of [[ann, 61_200_000], [ben, 32_900_000], [cat, 900_000], [dan, 700_000], [eva, 300_000]] as const) await prepare(next, rows, who, coins);
  const team = await foundTeam(next, rows, ["Deep Cave", "CAVE"], ann, [ben, cat, dan, eva]);
  /** Those who play a game on this day. */
  const play = async (server: Server, ...players: readonly Account[]): Promise<void> => {
    for (const who of players) await playGame(server, rows, who);
  };

  // The coins of five levels at once. The last of them comes after 21 days on which somebody has played.
  for (const [who, amount] of [[ann, 11_200_000], [ben, 4_000_000], [cat, 800_000], [dan, 700_000], [eva, 300_000]] as const) await invest(next, who, team, amount);
  await daysOfPlay(rows, 21, team, people, [ann]);
  await closeBooks(next, team, ann, ben);
  expect(await crystalOf(next, cat)).toMatchObject({ level: 5, bank: 430_100, invested: 17_000_000, playedDays: 21 });
  const first = await giftOf(next, ben, 5);
  expect(await open(next, ben, first)).toMatchObject({ awarded: 400_000 });
  await press(next, dan, team, "leave");
  expect(await press(next, ann, team, "remove", { player: await keyOf(next, ann, eva) })).toEqual({ share: 107_525 });

  // Those of five more, for which it has to be 90 days.
  const sent = newPress();
  for (const [who, amount, one] of [[ann, 50_000_000, sent], [ben, 28_900_000, newPress()], [cat, 100_000, newPress()]] as const) await invest(next, who, team, amount, one);
  await daysOfPlay(rows, 69, team, people, [ann, ben]);
  await play(next, ann, ben);
  await daysGoBy(rows, 1, [team], people);
  await closeBooks(next, team, ann, ben);
  // 69 days on which it paid for the levels 5 to 9, and one at level 10.
  const bank = 430_100 - 107_525 + 6_708_000 + 169_000;
  const given = { [ann.name]: 61_200_000, [ben.name]: 32_900_000, [cat.name]: 900_000 };
  const { paid, ...grown } = await crystalOf(next, ann);
  expect(grown).toEqual({ level: 10, bank, invested: 96_000_000, playedDays: 91, knownLevel: 0, isOpen: true, given, playedToday: [] });
  expect(paid).toMatchObject({ income: 169_000, own: 19_500, isSeen: false });
  await press(next, ann, team, "seen", { level: 10 });
  await press(next, ann, team, "seen", { day: paid!.day });
  const gifts = new Map<Account, object>([[ann, { 5: 1_120_000, 10: 5_000_000 }], [ben, { 10: 2_890_000 }], [cat, { 5: 80_000, 10: 10_000 }], [dan, { 5: 70_000 }], [eva, { 5: 30_000 }]]);
  const expectGifts = async (server: Server, when: string): Promise<void> => {
    for (const [who, boxes] of gifts) {
      expect(await giftsOf(server, who), `the boxes of ${who.name} ${when}`).toEqual(boxes);
      // 960,000 coins are asked for the trophy.
      expect(await keeps(server, who), `the trophies of ${who.name} ${when}`).toEqual(who === ann || who === ben ? ["trophy.emerald-keeper"] : []);
    }
  };
  await expectGifts(next, "at level 10");
  await expectCoinsToAddUp(rows);

  const liveAgain = yield;
  await withAllOn(liveAgain, rows, async () => {
    // Fay plays on the first of the two days as well, but comes into the team on the second.
    await play(liveAgain, ann, ben, cat, fay);
    await daysGoBy(rows, 1, [team], people);
    await press(liveAgain, fay, team, "apply");
    await letIn(liveAgain, ann, team, fay);
    await play(liveAgain, ann, fay, cat);
    await press(liveAgain, cat, team, "leave");
    await press(liveAgain, ann, team, "give", { ...newPress(), player: await keyOf(liveAgain, ann, ben), amount: 30_000 });
    await daysGoBy(rows, 1, [team], people);
    await closeBooks(liveAgain, team, ann, ben);
  });
  // What she gave stays in the crystal, without her name.
  await (await adminOf(liveAgain, rows)).deleteAccount(eva);
  people.splice(people.indexOf(eva), 1);
  gifts.delete(eva);
  const pursesOf = (server: Server) => Promise.all(people.map((who) => purse(server, who)));
  const purses = await pursesOf(liveAgain);

  const nextAgain = yield;
  // Three have played on the first day and two on the second, by the members of then: 58 and 52 percent of 325,000.
  const after = { level: 10, bank: bank - 30_000 + 188_500 + 169_000, invested: 96_000_000, playedDays: 93, knownLevel: 10, isOpen: true, given: { [ann.name]: 61_200_000, [ben.name]: 32_900_000, [fay.name]: 0 } };
  await expect.poll(async () => (await crystalOf(nextAgain, ann)).bank, { message: "the bank after the round of the start", timeout: 100_000 }).toBe(after.bank);
  const expectAll = async (when: string): Promise<void> => {
    expect(await crystalOf(nextAgain, ann), `the crystal ${when}`).toMatchObject(after);
    expect(await rows("SELECT active, level, income::integer FROM team_days WHERE team_id = $1 ORDER BY day DESC LIMIT 3", [team.id]), `the last days ${when}`).toEqual([
      { active: 2, level: 10, income: 169_000 },
      { active: 3, level: 10, income: 188_500 },
      { active: 2, level: 10, income: 169_000 }
    ]);
    await expectGifts(nextAgain, when);
    expect(await pursesOf(nextAgain), `the purses ${when}`).toEqual(purses);
    await expectCoinsToAddUp(rows);
  };
  await expectAll("after the return");
  // What has been seen is seen, and what was paid since is news.
  expect((await crystalOf(nextAgain, ann)).paid).toMatchObject({ income: 169_000, own: 19_500, isSeen: false });
  expect((await crystalOf(nextAgain, ben)).knownLevel, "the level ben has seen").toBe(0);

  // Pressed again, and started again: nothing comes a second time.
  expect(await invest(nextAgain, ann, team, 50_000_000, sent)).toMatchObject({ amount: 50_000_000, isNew: false });
  expect(await open(nextAgain, ben, first)).toMatchObject({ awarded: 0 });
  await closeBooks(nextAgain, team, ann, ben);
  await nextAgain.restart();
  await closeBooks(nextAgain, team, ann, ben);
  await expectAll("after another start");

  // Who has gone has theirs all the same, and who came meanwhile counts from their own day.
  for (const [who, level, coins] of [[ann, 10, 5_000_000], [cat, 10, 10_000], [cat, 5, 80_000], [dan, 5, 70_000]] as const) {
    const before = await purse(nextAgain, who);
    expect(await open(nextAgain, who, await giftOf(nextAgain, who, level)), `the box of ${who.name} for level ${level}`).toEqual({ awarded: coins, balance: before + coins });
  }
  await prepare(nextAgain, rows, fay, 25_000_000);
  await invest(nextAgain, fay, team, 25_000_000);
  await daysOfPlay(rows, 1, team, people, [fay, cat]);
  await closeBooks(nextAgain, team, ann, ben);
  expect(await crystalOf(nextAgain, fay)).toMatchObject({ level: 11, bank: after.bank + 179_400, invested: 121_000_000, playedDays: 94, given: { ...after.given, [fay.name]: 25_000_000 }, paid: { income: 179_400, own: 23_400 } });
  await expectCoinsToAddUp(rows);
});
