import type { AnalystWeek } from "@domino-poker/shared";
import { expect } from "vitest";

import { adminOf, idOf } from "../admin.js";
import { playTogether } from "../pages.js";
import type { Account, Server } from "../server.js";
import { story } from "../story.js";

interface Verdict {
  readonly match_id: string;
  readonly state: string;
  readonly rounds: number;
  readonly made_at: string;
}

/** The Analyst works out one round after another, and the games of the other stories wait with these. */
const LONG = { timeout: 480_000, interval: 500 };

export default story("games that were played under the live release are judged by the new one, each once", async function* (live, rows) {
  const four = [await live.register("ann"), await live.register("ben"), await live.register("cat"), await live.register("dan")];
  const [ann, ben, cat, dan] = four as [Account, Account, Account, Account];
  const verdictsOf = async (who: Account) => rows<Verdict>("SELECT match_id, state, rounds, made_at FROM match_verdicts WHERE user_id = $1 ORDER BY finished_at", [await idOf(rows, who)]);
  const judged = async (who: Account, games: readonly string[]): Promise<readonly Verdict[]> => {
    await expect.poll(async () => (await verdictsOf(who)).map(({ match_id, state, rounds }) => [match_id, state, rounds]), { message: `the games of ${who.name} that were judged`, ...LONG }).toEqual(games.map((id) => [id, "done", 1]));
    return verdictsOf(who);
  };
  // The server keeps a ranking for a minute, so it may be from before the last of these games was judged.
  const expectRoundsInWeek = (server: Server, who: Account, rounds: number): Promise<void> =>
    expect.poll(async () => (await server.ask<AnalystWeek>(who, "/review/week?of=this")).me, { message: `${who.name} in the ranking`, timeout: 90_000, interval: 1_000 }).toEqual({ status: "short", rounds });
  const first = await playTogether(live, four);

  const next = yield;
  const before = new Map<Account, readonly Verdict[]>();
  for (const who of four) before.set(who, await judged(who, [first]));
  await expectRoundsInWeek(next, ann, 1);

  const liveAgain = yield;
  const second = await playTogether(liveAgain, four);
  // The live release may know nothing of verdicts, so the database lets go of them by itself.
  const deleted = await idOf(rows, dan);
  // What a game leaves is written a moment after its end, and the account is there until then.
  await expect.poll(() => rows("SELECT 1 FROM match_user_outcomes WHERE match_id = $1 AND user_id = $2", [second, deleted]), { message: "the result of dan", timeout: 20_000 }).toHaveLength(1);
  await (await adminOf(liveAgain, rows)).deleteAccount(dan);

  const nextAgain = yield;
  for (const who of [ann, ben, cat]) {
    const [again] = await judged(who, [first, second]);
    expect(again, `the first game of ${who.name}, not judged anew`).toEqual(before.get(who)![0]);
    await expectRoundsInWeek(nextAgain, who, 2);
  }
  expect(await rows("SELECT 1 FROM match_verdicts WHERE user_id = $1", [deleted]), "the verdicts of dan, who is gone").toEqual([]);
});
