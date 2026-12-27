import { getStoreItem, INVITE_COINS, STARTING_COINS, type FriendLists, type OpenedParcel, type Parcels } from "@domino-poker/shared";
import { expect } from "vitest";

import type { Account, Server } from "../server.js";
import { story } from "../story.js";

const PAID = STARTING_COINS + INVITE_COINS.joined;
/** Dearer than what an account starts with: only with the coins of the gift it can be bought. */
const BOUGHT = "back.emerald-geometry";

const waiting = async (server: Server, who: Account) => (await server.ask<Parcels>(who, "/parcels")).parcels;
const open = (server: Server, who: Account, ref: string) => server.ask<OpenedParcel>(who, "/parcels/open", { ref });
const purse = async (server: Server, who: Account) => (await server.ask<{ balance: number }>(who, "/auth/me")).balance;

export default story("a gift for coming by a friend's link: one opened, one that waits", async function* (live) {
  const ann = await live.register("ann");

  const next = yield;
  const { code } = await next.ask<FriendLists>(ann, "/friends");
  const [bob, cat] = [await next.register("bob"), await next.register("cat")];
  for (const friend of [bob, cat]) await next.ask(friend, "/friends/claim", { code });
  const [bobs] = await waiting(next, bob);
  expect(await open(next, bob, bobs!.ref)).toEqual({ awarded: INVITE_COINS.joined, balance: PAID });
  const cats = await waiting(next, cat);
  expect(cats).toMatchObject([{ coins: INVITE_COINS.joined, why: { of: "invitedBy", name: ann.name } }]);

  const liveAgain = yield;
  expect([await purse(liveAgain, bob), await purse(liveAgain, cat)], "the purses of bob, who opened it, and of cat").toEqual([PAID, STARTING_COINS]);
  await liveAgain.ask(bob, "/store/buy", { itemId: BOUGHT });

  const nextAgain = yield;
  const left = PAID - getStoreItem(BOUGHT)!.price;
  expect(await open(nextAgain, bob, bobs!.ref), "bob's, opened again").toEqual({ awarded: 0, balance: left });
  expect(await waiting(nextAgain, cat), "what waits for cat").toEqual(cats);
  expect(await open(nextAgain, cat, cats[0]!.ref)).toEqual({ awarded: INVITE_COINS.joined, balance: PAID });
  expect(await open(nextAgain, cat, cats[0]!.ref), "cat's, opened again").toEqual({ awarded: 0, balance: PAID });
});
