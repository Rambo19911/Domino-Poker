import { expect } from "vitest";

import { deed, listsOf, makeFriends } from "../friends.js";
import { story } from "../story.js";

const NOBODY = { friends: [], asked: [], asking: [], blocked: [] };

export default story("two friends, one who has asked, one who is blocked", async function* (live) {
  const [ann, bob] = [await live.register("ann"), await live.register("bob")];

  const next = yield;
  const [cat, dan] = [await next.register("cat"), await next.register("dan")];
  await makeFriends(next, ann, bob);
  await deed(next, cat, "ask", ann);
  await deed(next, ann, "block", dan);
  const anns = { ...NOBODY, friends: [bob.name], asking: [cat.name], blocked: [dan.name] };
  expect(await listsOf(next, ann)).toEqual(anns);

  const liveAgain = yield;
  // All of them are ordinary players here, and somebody new comes.
  for (const player of [ann, bob, cat, dan]) await liveAgain.ask(await liveAgain.signIn(player), "/auth/me");
  const eva = await liveAgain.register("eva");

  const nextAgain = yield;
  expect(await listsOf(nextAgain, ann), "the lists of ann").toEqual(anns);
  expect(await listsOf(nextAgain, bob), "the lists of bob").toEqual({ ...NOBODY, friends: [ann.name] });
  // What waited can be answered, a block still holds and can be taken back, and whoever came meanwhile is a player like any other.
  expect(await deed(nextAgain, ann, "answer", cat)).toBe("friends");
  await deed(nextAgain, dan, "ask", ann);
  expect((await listsOf(nextAgain, ann)).asking, "who has asked ann, who blocked dan").toEqual([]);
  expect(await deed(nextAgain, ann, "unblock", dan)).toBe("unblocked");
  await makeFriends(nextAgain, ann, eva);
  expect([...(await listsOf(nextAgain, ann)).friends].sort()).toEqual([bob, cat, eva].map(({ name }) => name).sort());
});
