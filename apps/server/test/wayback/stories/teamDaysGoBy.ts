import { TEAM_CONFIG } from "@domino-poker/shared";
import { expect } from "vitest";

import { DAY_MS, purse } from "../friends.js";
import type { Account, Server } from "../server.js";
import { story } from "../story.js";
import { booksOf, chatOf, daysGoBy, expectCoinsToAddUp, foundTeam, mine, newPress, playGame, prepare, press, requestCoins, seenBy, type Team } from "../teams.js";

const { requestDays, disbandDays } = TEAM_CONFIG;
const FIRST = 3;
/** After them everything is over that waits for its day. */
const DAYS = Math.max(requestDays, disbandDays) + 1;

export default story("days that go by under the live release: what fell due is closed once", async function* (live, rows) {
  const [ann, fay] = [await live.register("ann"), await live.register("fay")];

  const next = yield;
  const [ben, cat, gus, hal, ivy] = [await next.register("ben"), await next.register("cat"), await next.register("gus"), await next.register("hal"), await next.register("ivy")];
  // One that is disbanded, with a bank that can not be shared to the last coin.
  await prepare(next, rows, ann, 100_001);
  const ends = await foundTeam(next, rows, ["Going Home", "HOME"], ann, [ben, cat]);
  await press(next, ann, ends, "deposit", { ...newPress(), amount: 100_001 });
  await press(next, ann, ends, "disband", { on: true });
  // One that goes on, with a request and an application nobody answers.
  await prepare(next, rows, fay, 50_000);
  const stays = await foundTeam(next, rows, ["Staying On", "STAY"], fay, [gus]);
  await press(next, fay, stays, "deposit", { ...newPress(), amount: 50_000 });
  const request = await requestCoins(next, gus, stays, 7_000);
  await press(next, hal, stays, "apply");

  const liveAgain = yield;
  const pursesOf = (server: Server) => Promise.all([ann, ben, cat, fay].map((who) => purse(server, who)));
  await playGame(liveAgain, rows, fay);
  await playGame(liveAgain, rows, gus);
  const goBy = (days: number): Promise<void> => daysGoBy(rows, days, [ends, stays], [ann, ben, cat, fay, gus, hal]);
  await goBy(FIRST);
  await playGame(liveAgain, rows, gus);
  await goBy(DAYS - FIRST);
  const before = await pursesOf(liveAgain);

  const nextAgain = yield;
  const refusals = async (who: Account): Promise<readonly string[]> => {
    const team = await mine(nextAgain, who);
    return team.role === "none" ? team.refusedBy.map(({ name }) => name) : [];
  };
  // The applications are the last that is looked after in a round.
  const endOfRound = (applicant: Account) => expect.poll(() => refusals(applicant), { message: `who did not let ${applicant.name} in`, timeout: 100_000 }).toEqual([stays.name]);
  const share = 33_333;
  const shared = [
    ["deposit", 100_001],
    ...Array.from({ length: 3 }, () => ["share", -share]),
    ["burned", -2]
  ];
  const expectAllClosed = async (when: string): Promise<void> => {
    const books = await rows<{ reason: string; delta: number }>("SELECT reason, delta::integer FROM team_ledger WHERE team_id = $1 ORDER BY created_at", [ends.id]);
    expect(books.map(({ reason, delta }) => [reason, delta]), `the books of ${ends.name} ${when}`).toEqual(shared);
    expect(await pursesOf(nextAgain), `the purses of ann, ben, cat and fay ${when}`).toEqual([...before.slice(0, 3).map((coins) => coins + share), before[3]]);
    expect(await seenBy(nextAgain, fay), `${stays.name} ${when}`).toMatchObject({ bank: 50_000, members: [fay.name, gus.name], requests: [], applicants: [] });
    expect(await booksOf(nextAgain, gus), `the books of ${stays.name} ${when}`).toEqual([["deposit", 50_000, 50_000, fay.name, fay.name]]);
    expect(await playedDays(stays), `the days of ${stays.name} ${when}`).toEqual({ written: [2, 1], counted: 2 });
    await expectCoinsToAddUp(rows);
  };
  /** How many played on each day that is in the books of a team, the first day first, and how many days the team counts. */
  const playedDays = async ({ id }: Team): Promise<object> => {
    const days = await rows<{ active: number }>("SELECT active FROM team_days WHERE team_id = $1 ORDER BY day", [id]);
    const [team] = await rows<{ played_days: number }>("SELECT played_days FROM teams WHERE id = $1", [id]);
    return { written: days.map(({ active }) => active), counted: team!.played_days };
  };

  await endOfRound(hal);
  const dayKey = (daysAgo: number): string => new Date(Date.now() - daysAgo * DAY_MS).toISOString().slice(0, 10).replaceAll("-", "");
  expect(await rows("SELECT day FROM team_days WHERE team_id = $1 ORDER BY day", [stays.id])).toEqual([{ day: dayKey(DAYS) }, { day: dayKey(DAYS - FIRST) }]);
  await expectAllClosed("after the return");
  expect((await chatOf(nextAgain, gus)).requests, "the request of gus").toEqual([{ requestId: request, state: "expired", granted: null, answer: null }]);
  // Everybody is told once how it ended.
  for (const who of [ann, ben, cat]) {
    const team = await mine(nextAgain, who);
    expect(team, `what ${who.name} is told`).toMatchObject({ role: "none", ended: { how: "closed", team: ends.name, share } });
    if (team.role === "none") await nextAgain.ask(who, "/teams/seen", { ended: team.ended!.at });
  }
  await press(nextAgain, hal, stays, "apply/read");

  // The same once more. That another application falls due shows that the round after the start has been.
  await press(nextAgain, ivy, stays, "apply");
  await daysGoBy(rows, DAYS, [ends, stays], [ann, ben, cat, fay, gus, hal, ivy]);
  await nextAgain.restart();
  await endOfRound(ivy);
  await expectAllClosed("after another start");
  for (const who of [ann, ben, cat, hal]) expect(await seenBy(nextAgain, who), `what ${who.name} is told`).toEqual({ ended: null, applied: [], refusedBy: [] });
});
