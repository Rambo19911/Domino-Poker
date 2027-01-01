import { randomUUID } from "node:crypto";

import { LETTERS_CONFIG, type FoundPlayer, type Letters, type MayWrite, type Reported, type Talk } from "@domino-poker/shared";
import { expect } from "vitest";

import { adminOf, idOf } from "../admin.js";
import { DAY_MS, makeFriends } from "../friends.js";
import { playTogether } from "../pages.js";
import type { Account, Server } from "../server.js";
import { story } from "../story.js";

interface PanelReport {
  readonly id: string;
  readonly reporter: { readonly name: string };
  readonly reported: { readonly id: string | null; readonly name: string };
}

const listsOf = async (server: Server, who: Account) => {
  const { threads, requests, from } = await server.ask<Letters>(who, "/letters");
  const rows = (list: Letters["threads"]) => list.map(({ with: { name }, state, unread }) => [name, state, unread]);
  return { threads: rows(threads), requests: rows(requests), from };
};
const keyOf = async (server: Server, who: Account, whom: Account): Promise<string> => (await server.ask<FoundPlayer>(who, `/friends/find?name=${whom.name}`)).player!.u;
const talkOf = async (server: Server, who: Account, whom: Account): Promise<Talk> => server.ask<Talk>(who, `/letters/with/${await keyOf(server, who, whom)}`);
const mayWrite = async (server: Server, who: Account, whom: Account): Promise<MayWrite> => (await talkOf(server, who, whom)).may;
/** Who wrote what: `true` for the reader's own. */
const wordsOf = ({ letters }: Talk) => letters.map(({ mine, text }) => [mine, text]);
const write = async (server: Server, who: Account, whom: Account, text: string, pressId: string = randomUUID()): Promise<void> => void (await server.ask(who, "/letters/send", { to: await keyOf(server, who, whom), pressId, text }));
const answer = async (server: Server, who: Account, whom: Account, accept: boolean): Promise<unknown> => server.ask(who, "/letters/answer", { threadId: (await talkOf(server, who, whom)).thread!.id, accept });

export default story("letters, requests and a report outlive a return, and what fell due meanwhile is cleared", async function* (live, rows) {
  const four = [await live.register("ann"), await live.register("ben"), await live.register("cat"), await live.register("dan")];
  const [ann, ben, cat, dan] = four as [Account, Account, Account, Account];

  const next = yield;
  await makeFriends(next, ann, ben);
  expect([await mayWrite(next, ann, ben), await mayWrite(next, cat, ann)]).toEqual(["open", "not_allowed"]);
  await playTogether(next, four);
  await expect.poll(() => mayWrite(next, cat, ann), { message: "who has sat at one table", timeout: 20_000 }).toBe("request");

  const pleasure = randomUUID();
  await write(next, ann, ben, "Shall we play again?");
  await write(next, ben, ann, "With pleasure", pleasure);
  await write(next, cat, ann, "That was a fine game");
  // Dan has written to all three: one says yes, one no, and one does not answer.
  for (const whom of [ann, ben, cat]) await write(next, dan, whom, "Good evening");
  await answer(next, ben, dan, true);
  await answer(next, ann, dan, false);
  const { thread } = await talkOf(next, ben, dan);
  expect((await next.ask<Reported>(ben, "/letters/report", { threadId: thread!.id, reason: "Writes too much" })).answer).toBe("reported");
  await next.ask(ben, "/letters/settings", { from: "friends" });
  const before = [await listsOf(next, ann), await listsOf(next, ben), await listsOf(next, cat)];
  expect(before).toEqual([
    { threads: [[ben.name, "open", 1]], requests: [[cat.name, "asks", 1]], from: "all" },
    { threads: [[dan.name, "open", expect.any(Number)], [ann.name, "open", expect.any(Number)]], requests: [], from: "friends" },
    { threads: [[ann.name, "waits", 0]], requests: [[dan.name, "asks", 1]], from: "all" }
  ]);
  const reports = async (server: Server) => ((await (await adminOf(server, rows)).look("/admin/letter-reports?limit=100&offset=0")) as { reports: readonly PanelReport[] }).reports.find(({ reporter }) => reporter.name === ben.name);
  expect(await reports(next)).toMatchObject({ reported: { name: dan.name } });

  const liveAgain = yield;
  // The live release may know nothing of letters: what goes with an account goes by the database, and what is due waits.
  await (await adminOf(liveAgain, rows)).deleteAccount(dan);
  await playTogether(liveAgain, [ann, ben, cat, await liveAgain.register("eve")]);
  const [anns, bens, cats] = [await idOf(rows, ann), await idOf(rows, ben), await idOf(rows, cat)];
  const long = Date.now() - (LETTERS_CONFIG.keptDays + 1) * DAY_MS;
  await rows("UPDATE letters SET created_at = $1 WHERE author_id = $2", [long, anns]);
  await rows("UPDATE table_meetings SET met_at = $1 WHERE $2 IN (user_id, other_id)", [long, cats]);

  const nextAgain = yield;
  const due = async () => [await rows("SELECT 1 FROM letters WHERE author_id = $1", [anns]), await rows("SELECT 1 FROM table_meetings WHERE user_id = $1 AND met_at <= $2", [cats, long])];
  await expect.poll(due, { message: "what was due", timeout: 100_000, interval: 500 }).toEqual([[], []]);
  expect(await listsOf(nextAgain, ann), "the lists of ann").toEqual(before[0]);
  expect(await listsOf(nextAgain, ben), "the lists of ben").toEqual({ threads: [[ann.name, "open", expect.any(Number)]], requests: [], from: "friends" });
  expect(await listsOf(nextAgain, cat), "the lists of cat").toEqual({ ...before[2]!, requests: [] });
  // The same press again is the same letter.
  await write(nextAgain, ben, ann, "With pleasure", pleasure);
  expect(wordsOf(await talkOf(nextAgain, ann, ben)), "the letters that are not old").toEqual([[false, "With pleasure"]]);
  // Ann says yes after the return, though they have not met for long.
  await answer(nextAgain, ann, cat, true);
  await write(nextAgain, cat, ann, "Thank you");
  expect(wordsOf(await talkOf(nextAgain, ann, cat))).toEqual([[false, "That was a fine game"], [false, "Thank you"]]);

  const report = (await reports(nextAgain))!;
  expect(report, "the account is gone, and its name stays in the report").toMatchObject({ reported: { id: null, name: dan.name } });
  const admin = await adminOf(nextAgain, rows);
  expect(await admin.look(`/admin/letter-reports/${report.id}`)).toMatchObject({ letters: [{ by: "reported", text: "Good evening" }] });
  expect(await rows("SELECT 1 FROM letter_threads WHERE low_id = ANY ($1) AND high_id = ANY ($1)", [[anns, bens, cats]]), "the talks that are left").toHaveLength(2);
});
