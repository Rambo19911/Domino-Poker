import { CRYSTAL_BONUSES, CRYSTAL_LEVELS, STARTING_COINS } from "@domino-poker/shared";
import { expect } from "vitest";

import { bonusBoxesOf, closeBooks, crystalOf, giftOf, giftsOf, invest, keeps } from "../crystal.js";
import { open, purse } from "../friends.js";
import type { Account } from "../server.js";
import { story } from "../story.js";
import { daysOfPlay, expectCoinsToAddUp, foundTeam, letIn, prepare, press, withAllOn } from "../teams.js";

/** So many percent of a level's income a day brings on which one member has played. */
const PERCENT = 46;

export default story("a crystal from its first coin to its last level, and the days for the tenth go by under the live release", async function* (live, rows) {
  const ann = await live.register("ann");

  let server = yield;
  const [ben, cat, dan] = [await server.register("ben"), await server.register("cat"), await server.register("dan")];
  const people = [ann, ben, cat, dan];
  // Each page asks once as it opens. Who asks for the first time after the days that go by here would count as an account from before boxes.
  expect(await Promise.all(people.map((who) => bonusBoxesOf(server, who)))).toEqual([[], [], [], []]);
  // Ann has 5,000 more than she needs. By the trophies of the levels 10 and 20, which ask for 960,000 and 3,970,000: ben has
  // enough for the first and a coin too little for the second, and with cat it is the other way round.
  for (const [who, coins] of [[ann, 992_059_994 + 5_000], [ben, 3_969_999], [cat, 3_970_000], [dan, 7]] as const) await prepare(server, rows, who, coins);
  const team = await foundTeam(server, rows, ["Thirty Steps", "STEP"], ann, [ben]);
  /** What the others give for a level. All else is ann's. */
  const others: Readonly<Record<number, readonly [Account, number]>> = { 3: [ben, 1_000_000], 8: [cat, 959_999], 12: [ben, 2_969_999], 14: [cat, 3_010_001], 16: [dan, 7] };

  const inTeam = new Set([ann, ben]);
  let [played, bank] = [0, 0];
  const playDays = async (days: number, level: number): Promise<void> => {
    await daysOfPlay(rows, days, team, people, [ann]);
    await closeBooks(server, team, ann, ben);
    played += days;
    bank += (days * CRYSTAL_LEVELS[level - 1]!.income * PERCENT) / 100;
  };
  const expectLevel = async (level: number, when: string): Promise<void> => expect(await crystalOf(server, ann), when).toMatchObject({ level, bank, playedDays: played });
  /** All coins for the next level but the last one. Who gives some for it comes into the team now, if they are not there yet. */
  const giveFor = async (level: number): Promise<void> => {
    const [who, amount] = others[level] ?? [undefined, 0];
    if (who !== undefined && !inTeam.has(who)) {
      await press(server, who, team, "apply");
      await letIn(server, ann, team, who);
      inTeam.add(who);
    }
    if (who !== undefined) await invest(server, who, team, amount);
    await invest(server, ann, team, CRYSTAL_LEVELS[level - 1]!.price - amount - 1);
  };
  /** Of each second level that waits for days its last coin comes last, and of the others its last day. */
  const climbTo = async (level: number): Promise<void> => {
    const missing = Math.max(0, CRYSTAL_LEVELS[level - 1]!.days - played);
    const dayIsLast = missing > 0 && level % 2 === 1;
    await giveFor(level);
    if (missing > 0) await playDays(missing - Number(dayIsLast), level - 1);
    if (dayIsLast) await invest(server, ann, team, 1);
    await expectLevel(level - 1, `level ${level} but for a ${dayIsLast ? "day" : "coin"}`);
    if (dayIsLast) await playDays(1, level - 1);
    else await invest(server, ann, team, 1);
    await expectLevel(level, `level ${level}`);
  };

  for (let level = 1; level <= 9; level += 1) await climbTo(level);
  await giveFor(10);
  await invest(server, ann, team, 1);
  await playDays(13, 9);
  await expectLevel(9, "level 10 but for two days");
  expect(await giftsOf(server, cat), "what cat has got back").toEqual({});

  // The two days: level 10 comes under the live release.
  server = yield;
  await withAllOn(server, rows, () => playDays(2, 9));

  server = yield;
  await expect.poll(async () => (await crystalOf(server, ann)).bank, { message: "the bank after the round of the start", timeout: 100_000 }).toBe(6_364_100);
  await expectLevel(10, "level 10");
  expect(await Promise.all(people.map((who) => keeps(server, who))), "who keeps the trophy of level 10").toEqual([["trophy.emerald-keeper"], ["trophy.emerald-keeper"], [], []]);

  for (let level = 11; level <= 29; level += 1) await climbTo(level);
  await giveFor(30);
  await expectLevel(29, "level 30 but for a coin");
  // More than it lacks is not taken, and then it takes nothing.
  expect(await invest(server, ann, team, 5_001)).toMatchObject({ amount: 1, balance: STARTING_COINS + 5_000 });
  await expect(invest(server, ann, team, 1)).rejects.toThrow('409 {"error":"finished"}');
  await playDays(1, 30);
  expect(await crystalOf(server, ann)).toMatchObject({
    ...{ level: 30, invested: 1_000_000_000, playedDays: 91, isOpen: false, bank: 6_364_100 + 460_000 },
    given: { [ann.name]: 992_059_994, [ben.name]: 3_969_999, [cat.name]: 3_970_000, [dan.name]: 7 }
  });

  // A tenth of what each had given by levels 5, 10, 15 and 20. What is too little for a coin counts for the next of them.
  const gifts = [{ 5: 1_600_000, 10: 7_804_000, 15: 12_902_000, 20: 16_599_999 }, { 5: 100_000, 15: 296_999 }, { 10: 95_999, 15: 301_001 }, {}];
  expect(await Promise.all(people.map((who) => giftsOf(server, who))), "the boxes of ann, ben, cat and dan").toEqual(gifts);
  expect(await Promise.all(people.map((who) => bonusBoxesOf(server, who))), "the boxes with the ten bonuses").toEqual(people.map(() => CRYSTAL_BONUSES.map(({ level }) => level)));
  expect(await Promise.all(people.map((who) => keeps(server, who))), "the trophies of ann, ben, cat and dan").toEqual([["trophy.emerald-keeper", "trophy.sapphire-keeper"], ["trophy.emerald-keeper"], ["trophy.sapphire-keeper"], []]);
  for (const [n, who] of people.entries()) for (const level of Object.keys(gifts[n]!)) await open(server, who, await giftOf(server, who, Number(level)));
  expect(await Promise.all(people.map((who) => purse(server, who))), "the purses of ann, ben, cat and dan").toEqual([5_000 + 38_905_999, 396_999, 397_000, 0].map((coins) => STARTING_COINS + coins));
  const [sums] = await rows(
    `SELECT (SELECT -SUM(delta) FROM coin_ledger WHERE reason = 'crystal_invest' AND split_part(ref, ':', 1) = $1)::integer AS out_of_purses,
            (SELECT SUM(delta) FROM coin_ledger WHERE reason = 'crystal_back' AND split_part(ref, ':', 1) = $1)::integer AS back,
            (SELECT SUM(income) FROM team_days WHERE team_id = $1)::integer AS paid`,
    [team.id]
  );
  expect(sums).toEqual({ out_of_purses: 1_000_000_000, back: 39_699_998, paid: 6_824_100 });
  await expectCoinsToAddUp(rows);
});
