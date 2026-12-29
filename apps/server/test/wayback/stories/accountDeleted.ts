import { INVITE_COINS, STARTING_COINS, type FriendLists } from "@domino-poker/shared";
import { expect } from "vitest";

import { adminOf, idOf } from "../admin.js";
import { boxes, deed, listsOf, makeFriends, open, playEnough, purse, waiting } from "../friends.js";
import type { Account } from "../server.js";
import { story } from "../story.js";

const { joined, played, inviter } = INVITE_COINS;

export default story("an account that is deleted while the live release is back", async function* (live, rows) {
  const bob = await live.register("bob");

  const next = yield;
  const linkOf = async (who: Account) => (await next.ask<FriendLists>(who, "/friends")).code;
  // Friends by links in both directions, a box that waits, and blocks in both directions.
  const code = await linkOf(bob);
  const gone = await next.register("gone");
  await next.ask(gone, "/friends/claim", { code });
  expect(await waiting(next, gone)).toHaveLength(1);
  const codeOfGone = await linkOf(gone);
  const [cat, dan] = [await next.register("cat"), await next.register("dan")];
  await next.ask(cat, "/friends/claim", { code: codeOfGone });
  await deed(next, dan, "block", gone);
  await deed(next, gone, "block", dan);
  await makeFriends(next, bob, cat);

  const liveAgain = yield;
  // The live release knows nothing of what is new about the account, so the database has to let go of that by itself.
  const deleted = await idOf(rows, gone);
  await (await adminOf(liveAgain, rows)).deleteAccount(gone);
  for (const player of [bob, cat, dan]) await liveAgain.ask(player, "/auth/me");
  await playEnough(rows, cat);

  const nextAgain = yield;
  const tables = await rows<{ name: string }>("SELECT table_name AS name FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'user_id'");
  for (const { name } of tables) expect(await rows(`SELECT 1 FROM ${name} WHERE user_id = $1`, [deleted]), `what is left in ${name}`).toEqual([]);
  expect(await listsOf(nextAgain, bob), "the lists of bob").toEqual({ friends: [cat.name], asked: [], asking: [], blocked: [] });
  expect(await listsOf(nextAgain, dan), "the lists of dan").toEqual({ friends: [], asked: [], asking: [], blocked: [] });
  // A friend keeps what they came by: cat has played enough since, and is paid without the one whose link it was.
  const cats = await boxes(nextAgain, cat, 2);
  expect(cats.map(({ coins, why }) => [coins, why])).toEqual([[joined, { of: "invitedBy", name: gone.name }], [played, { of: "fiveGames" }]]);
  for (const box of cats) await open(nextAgain, cat, box);
  expect(await purse(nextAgain, cat)).toBe(STARTING_COINS + joined + played);
  // The inviter's part is nobody's now.
  expect(await rows("SELECT 1 FROM parcels WHERE coins = $1 AND user_id IN (SELECT id FROM users WHERE username = ANY ($2))", [inviter, [bob.name, cat.name, dan.name]])).toEqual([]);
});
