import { expect } from "vitest";

import { adminOf } from "../admin.js";
import { purse } from "../friends.js";
import { story } from "../story.js";
import { booksOf, expectCoinsToAddUp, foundTeam, keyOf, leaderOf, letIn, newPress, prepare, press, requestCoins, seenBy } from "../teams.js";

export default story("members who are deleted or banned while the live release is back", async function* (live, rows) {
  const [ann, ben] = [await live.register("ann"), await live.register("ben")];

  const next = yield;
  const [cat, dan, kit, eva, fay] = [await next.register("cat"), await next.register("dan"), await next.register("kit"), await next.register("eva"), await next.register("fay")];
  for (const who of [ann, ben, cat]) await prepare(next, rows, who, 40_000);
  const team = await foundTeam(next, rows, ["Open Doors", "DOOR"], ann, [ben, cat]);
  for (const [who, amount] of [[ann, 40_000], [ben, 11_000], [cat, 9_000]] as const) await press(next, who, team, "deposit", { ...newPress(), amount });
  await requestCoins(next, ben, team, 3_000);
  await requestCoins(next, cat, team, 4_000);
  for (const who of [kit, dan]) await press(next, who, team, "apply");
  const other = await foundTeam(next, rows, ["Two Chairs", "TWO"], eva, [fay]);

  const liveAgain = yield;
  const admin = await adminOf(liveAgain, rows);
  for (const who of [ben, kit]) await admin.deleteAccount(who);
  for (const who of [cat, eva]) await admin.ban(who);
  const anns = await purse(liveAgain, ann);

  const nextAgain = yield;
  // With a member goes their request, and with an applicant what they have asked. Whoever is banned stays, and leads nobody.
  const all = { bank: 60_000, leader: [ann.name], members: [ann.name, cat.name], requests: [[cat.name, 4_000, "for a frame"]], applicants: [dan.name] };
  expect(await seenBy(nextAgain, ann), team.name).toMatchObject(all);
  await expect.poll(() => leaderOf(rows, other), { message: `who leads ${other.name}` }).toBe(fay.name);
  expect(await seenBy(nextAgain, fay), other.name).toMatchObject({ leader: [fay.name], members: [eva.name, fay.name] });

  // The other applicant gets the place, and whoever is banned can be removed, with the share they have put in.
  await letIn(nextAgain, ann, team, dan);
  expect(await press(nextAgain, ann, team, "remove", { player: await keyOf(nextAgain, ann, cat) })).toEqual({ share: 9_000 });
  expect(await seenBy(nextAgain, dan)).toMatchObject({ bank: 51_000, members: [ann.name, dan.name], requests: [] });
  expect(await booksOf(nextAgain, dan), "the books of the bank").toEqual([
    ["deposit", 40_000, 40_000, ann.name, ann.name],
    ["deposit", 11_000, 51_000, null, null],
    ["deposit", 9_000, 60_000, cat.name, cat.name],
    ["share", -9_000, 51_000, cat.name, ann.name]
  ]);
  expect(await purse(nextAgain, ann), "the purse of ann").toBe(anns);
  await expectCoinsToAddUp(rows);
});
