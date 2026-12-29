import { getStoreItem, STARTING_COINS } from "@domino-poker/shared";
import { expect } from "vitest";

import { adminOf } from "../admin.js";
import { purse } from "../friends.js";
import type { Account, Server } from "../server.js";
import { story } from "../story.js";
import { booksOf, expectCoinsToAddUp, foundTeam, keyOf, letIn, newPress, playGame, prepare, press, requestCoins, seenBy } from "../teams.js";

const BOUGHT = "back.emerald-geometry";

export default story("a team, its bank and the purses of its members", async function* (live, rows) {
  const [ann, ben] = [await live.register("ann"), await live.register("ben")];

  const next = yield;
  const [cat, dan] = [await next.register("cat"), await next.register("dan")];
  await prepare(next, rows, ann, 500_000);
  await prepare(next, rows, ben, 300_000);
  const team = await foundTeam(next, rows, ["Night Owls", "OWL"], ann, [ben, cat]);
  await press(next, dan, team, "apply");
  // Each of the ways coins take, with the press that is sent again later.
  const deposit = { ...newPress(), amount: 400_000 };
  await press(next, ann, team, "deposit", deposit);
  await press(next, ben, team, "deposit", { ...newPress(), amount: 250_000 });
  const approval = { items: [{ requestId: await requestCoins(next, cat, team, 120_000), amount: 100_000 }] };
  await press(next, ann, team, "grant", approval);
  const gift = { ...newPress(), player: await keyOf(next, ann, ben), amount: 50_000 };
  await press(next, ann, team, "give", gift);
  const toEach = { ...newPress(), player: null, amount: 10_000 };
  await press(next, ann, team, "give", toEach);
  const waits = await requestCoins(next, ben, team, 5_000, "for a back");

  const [ofTeam, ofBooks] = [await seenBy(next, ann), await booksOf(next, ann)];
  expect(ofTeam).toMatchObject({ bank: 470_000, leader: [ann.name], members: [ann.name, ben.name, cat.name], requests: [[ben.name, 5_000, "for a back"]], applicants: [dan.name] });
  expect(ofBooks).toEqual([
    ["deposit", 400_000, 400_000, ann.name, ann.name],
    ["deposit", 250_000, 650_000, ben.name, ben.name],
    ["grant", -100_000, 550_000, cat.name, ann.name],
    ["grant", -50_000, 500_000, ben.name, ann.name],
    ...[ann, ben, cat].map(({ name }, n) => ["grant", -10_000, 490_000 - n * 10_000, name, ann.name])
  ]);
  const pursesOf = (server: Server, people: readonly Account[]) => Promise.all(people.map((who) => purse(server, who)));
  const inPurses = [STARTING_COINS + 110_000, STARTING_COINS + 110_000, STARTING_COINS + 110_000, STARTING_COINS];
  expect(await pursesOf(next, [ann, ben, cat, dan]), "the purses").toEqual(inPurses);
  await expectCoinsToAddUp(rows);

  const liveAgain = yield;
  expect(await pursesOf(liveAgain, [ann, ben, cat, dan]), "the purses").toEqual(inPurses);
  // Ordinary things of an ordinary day: a purchase, a game that pays, another name, and what others and the admin see of a member.
  await liveAgain.ask(ann, "/store/buy", { itemId: BOUGHT });
  inPurses[0]! -= getStoreItem(BOUGHT)!.price;
  inPurses[1] = await playGame(liveAgain, rows, ben);
  expect(inPurses[1], "the purse of ben after a game he won").toBeGreaterThan(STARTING_COINS + 110_000);
  const lea = { ...cat, name: cat.name.replace("cat", "lea") };
  await liveAgain.ask(cat, "/auth/me", { username: lea.name, avatar: "avatar-01" }, "PATCH");
  const { player } = await liveAgain.ask<{ player: { u: string } }>(dan, `/friends/find?name=${ann.name}`);
  await liveAgain.ask(dan, `/profile/${player.u}`);
  await (await adminOf(liveAgain, rows)).look("/admin/analytics/coins?days=7");
  await liveAgain.signIn(lea);
  await expectCoinsToAddUp(rows);

  const nextAgain = yield;
  const renamed = <Told>(told: Told): Told => JSON.parse(JSON.stringify(told).replaceAll(cat.name, lea.name)) as Told;
  expect(await seenBy(nextAgain, ann), "the team").toEqual(renamed(ofTeam));
  expect(await booksOf(nextAgain, ben), "the books of the bank").toEqual(renamed(ofBooks));
  expect(await pursesOf(nextAgain, [ann, ben, lea, dan]), "the purses").toEqual(inPurses);

  // Nothing is paid twice, and what waited goes on.
  expect(await press(nextAgain, ann, team, "deposit", deposit)).toMatchObject({ isNew: false });
  for (const [what, sent] of [["grant", approval], ["give", gift], ["give", toEach]] as const) expect(await press(nextAgain, ann, team, what, sent), `${what}, sent again`).toEqual({ isNew: false });
  expect(await press(nextAgain, ann, team, "grant", { items: [{ requestId: waits, amount: 5_000 }] })).toEqual({ isNew: true });
  await letIn(nextAgain, ann, team, dan);
  expect(await seenBy(nextAgain, dan)).toMatchObject({ bank: 465_000, members: [ann, ben, lea, dan].map(({ name }) => name), requests: [] });
  inPurses[1]! += 5_000;
  expect(await pursesOf(nextAgain, [ann, ben, lea, dan]), "the purses").toEqual(inPurses);
  await expectCoinsToAddUp(rows);
});
