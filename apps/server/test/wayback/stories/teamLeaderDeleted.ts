import { expect } from "vitest";

import { adminOf, idOf } from "../admin.js";
import { purse } from "../friends.js";
import { story } from "../story.js";
import { booksOf, chatOf, expectCoinsToAddUp, foundTeam, keyOf, leaderOf, letIn, newPress, prepare, press, requestCoins, seenBy } from "../teams.js";

export default story("a leader who is deleted while the live release is back", async function* (live, rows) {
  const [ann, eva] = [await live.register("ann"), await live.register("eva")];

  const next = yield;
  const [ben, cat, dan, fay] = [await next.register("ben"), await next.register("cat"), await next.register("dan"), await next.register("fay")];
  await prepare(next, rows, ann, 100_000);
  const team = await foundTeam(next, rows, ["Long Road", "ROAD"], ann, [cat, ben]);
  await press(next, ann, team, "deposit", { ...newPress(), amount: 90_000 });
  // Rows that name the account once and twice.
  for (const [who, amount] of [[ben, 20_000], [ann, 10_000]] as const) await press(next, ann, team, "give", { ...newPress(), player: await keyOf(next, ann, who), amount });
  const waits = await requestCoins(next, cat, team, 5_000);
  await press(next, dan, team, "apply");
  await press(next, ann, team, "disband", { on: true });
  // A team in which nobody else is.
  await prepare(next, rows, eva, 30_000);
  const alone = await foundTeam(next, rows, ["One Alone", "ONE"], eva);
  await press(next, eva, alone, "deposit", { ...newPress(), amount: 30_000 });
  await press(next, fay, alone, "apply");

  const liveAgain = yield;
  const purses = { ben: await purse(liveAgain, ben), cat: await purse(liveAgain, cat) };
  // Of the two who will be left cat came first into the team, and ben was here last.
  await rows("UPDATE users SET last_seen_at = $2 WHERE id = $1", [await idOf(rows, cat), Date.now() - 3_600_000]);
  await rows("UPDATE users SET last_seen_at = $2 WHERE id = $1", [await idOf(rows, ben), Date.now()]);
  const admin = await adminOf(liveAgain, rows);
  await admin.deleteAccount(ann);
  await admin.deleteAccount(eva);

  const nextAgain = yield;
  // Nobody has opened a page yet.
  await expect.poll(() => leaderOf(rows, team), { message: `who leads ${team.name}` }).toBe(ben.name);
  const left = { bank: 60_000, leader: [ben.name], members: [cat.name, ben.name], requests: [[cat.name, 5_000, "for a frame"]] };
  expect(await seenBy(nextAgain, ben)).toMatchObject({ ...left, applicants: [dan.name], closes: { by: null } });
  expect(await booksOf(nextAgain, cat), "the books of the bank").toEqual([
    ["deposit", 90_000, 90_000, null, null],
    ["grant", -20_000, 70_000, ben.name, null],
    ["grant", -10_000, 60_000, null, null]
  ]);
  const { lines } = await chatOf(nextAgain, cat);
  expect(lines.filter(({ kind }) => kind === "leader"), "what the chat says of the new leader").toMatchObject([{ player: { name: ben.name }, by: null }]);

  // The new leader can do all that waited for the one who is gone.
  await press(nextAgain, ben, team, "disband", { on: false });
  await press(nextAgain, ben, team, "grant", { items: [{ requestId: waits, amount: 5_000 }] });
  await letIn(nextAgain, ben, team, dan);
  expect(await seenBy(nextAgain, dan)).toMatchObject({ bank: 55_000, members: [cat.name, ben.name, dan.name], requests: [], closes: null });
  expect({ ben: await purse(nextAgain, ben), cat: await purse(nextAgain, cat) }, "the purses").toEqual({ ben: purses.ben, cat: purses.cat + 5_000 });

  // Where nobody is left the team is closed, its coins are nobody's, and its name is free. Whoever had asked it waits no more.
  const [closed] = await rows("SELECT bank::integer, closed_at IS NOT NULL AS closed FROM teams WHERE id = $1", [alone.id]);
  expect(closed, alone.name).toEqual({ bank: 0, closed: true });
  expect(await rows("SELECT reason, delta::integer FROM team_ledger WHERE team_id = $1 ORDER BY created_at", [alone.id])).toEqual([{ reason: "deposit", delta: 30_000 }, { reason: "burned", delta: -30_000 }]);
  expect(await seenBy(nextAgain, fay)).toEqual({ ended: null, applied: [], refusedBy: [] });
  expect(await nextAgain.ask(fay, `/teams/free?name=${encodeURIComponent(alone.name)}&tag=ONE`)).toEqual({ name: "free", tag: "free" });
  await expectCoinsToAddUp(rows);
});
