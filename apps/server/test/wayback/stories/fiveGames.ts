import { INVITE_COINS, STARTING_COINS, type FriendLists, type InvitedFriends } from "@domino-poker/shared";
import { expect } from "vitest";

import { boxes, open, playEnough, purse } from "../friends.js";
import type { Account } from "../server.js";
import { story } from "../story.js";

const { joined, played, inviter } = INVITE_COINS;

const forFriend = (friend: Account) => ({ coins: inviter, why: { of: "bonusCame", name: friend.name } });

export default story("the coins for a friend who plays: earned under one release, opened under the other", async function* (live, rows) {
  const ann = await live.register("ann");

  const next = yield;
  const { code } = await next.ask<FriendLists>(ann, "/friends");
  const [bob, cat] = [await next.register("bob"), await next.register("cat")];
  for (const friend of [bob, cat]) await next.ask(friend, "/friends/claim", { code });
  await playEnough(rows, bob);
  // Whoever comes is looked at right away, and nobody has to wait for the next minute.
  await next.visit(bob);
  const [annsForBob] = await boxes(next, ann, 1);
  expect(annsForBob).toMatchObject(forFriend(bob));
  expect(await open(next, ann, annsForBob)).toEqual({ awarded: inviter, balance: STARTING_COINS + inviter });
  const bobs = await boxes(next, bob, 2);
  expect(bobs.map(({ coins, why }) => [coins, why.of])).toEqual([[joined, "invitedBy"], [played, "fiveGames"]]);
  expect(await open(next, bob, bobs[1])).toEqual({ awarded: played, balance: STARTING_COINS + played });

  const liveAgain = yield;
  expect([await purse(liveAgain, ann), await purse(liveAgain, bob), await purse(liveAgain, cat)], "the purses of ann, bob and cat").toEqual([STARTING_COINS + inviter, STARTING_COINS + played, STARTING_COINS]);
  await playEnough(rows, cat);

  const nextAgain = yield;
  // Cat has played under the release before: it counts, and it is ann's second friend. Bob is paid for no second time.
  const [annsForCat] = await boxes(nextAgain, ann, 1);
  expect(annsForCat).toMatchObject(forFriend(cat));
  expect(await open(nextAgain, ann, annsForBob), "the box for bob, opened again").toEqual({ awarded: 0, balance: STARTING_COINS + inviter });
  expect(await open(nextAgain, ann, annsForCat)).toEqual({ awarded: inviter, balance: STARTING_COINS + 2 * inviter });
  for (const [who, before] of [[bob, STARTING_COINS + played], [cat, STARTING_COINS]] as const) {
    let balance: number = before;
    for (const box of await boxes(nextAgain, who, who === bob ? 1 : 2)) expect(await open(nextAgain, who, box)).toEqual({ awarded: box.coins, balance: (balance += box.coins) });
    expect(balance, `the purse of ${who.name}`).toBe(STARTING_COINS + joined + played);
  }
  const { invited } = await nextAgain.ask<InvitedFriends>(ann, "/friends/invited");
  expect(invited.map(({ player, state }) => [player.name, state])).toEqual([[bob.name, "paid"], [cat.name, "paid"]]);
});
