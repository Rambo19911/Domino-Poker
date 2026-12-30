import { expect } from "vitest";

import { adminOf } from "../admin.js";
import { closeBooks, crystalOf, giftsOf, invest } from "../crystal.js";
import type { Server } from "../server.js";
import { story } from "../story.js";
import { daysOfPlay, expectCoinsToAddUp, foundTeam, prepare } from "../teams.js";

export default story(
  "the crystal switched off, the live release back, and switched on again",
  async function* (live, rows) {
    const ann = await live.register("ann");

    const next = yield;
    const ben = await next.register("ben");
    await prepare(next, rows, ann, 17_000_010);
    const team = await foundTeam(next, rows, ["Cold Light", "COLD"], ann, [ben]);
    await invest(next, ann, team, 17_000_000);
    /** Days on which both play go by, and are closed. */
    const pass = async (server: Server, days: number): Promise<void> => {
      await daysOfPlay(rows, days, team, [ann, ben], [ann, ben]);
      await closeBooks(server, team, ann, ben);
    };
    await pass(next, 19);
    const paid = { level: 4, bank: 413_400, invested: 17_000_000, playedDays: 19, isOpen: true };
    expect(await crystalOf(next, ann)).toMatchObject(paid);
    await (await adminOf(next, rows)).turn("crystal", false);
    await pass(next, 1);
    const waits = { ...paid, playedDays: 20, isOpen: false };
    expect(await crystalOf(next, ann)).toMatchObject(waits);

    // Teams may be switched off too. The round of a start closes the day all the same.
    const liveAgain = yield;
    await daysOfPlay(rows, 1, team, [ann, ben], [ann, ben]);
    await liveAgain.restart();
    await expect.poll(() => rows("SELECT level, played_days FROM teams WHERE id = $1", [team.id]), { message: "the day after the round of the start", timeout: 100_000 }).toEqual([{ level: 5, played_days: 21 }]);

    // Level 5 has come under the live release. What it gives back was given for it, and does not wait for the switch as the days do.
    const nextAgain = yield;
    await expect.poll(() => giftsOf(nextAgain, ann), { message: "what ann gets back", timeout: 100_000 }).toEqual({ 5: 1_700_000 });
    expect(await crystalOf(nextAgain, ann)).toMatchObject({ level: 5, invested: 17_000_000, playedDays: 21, isOpen: false });
    await expect(invest(nextAgain, ann, team, 10)).rejects.toThrow('503 {"error":"switched_off"}');
    await (await adminOf(nextAgain, rows)).turn("crystal", true);
    await pass(nextAgain, 1);
    expect(await crystalOf(nextAgain, ann)).toMatchObject({ level: 5, bank: 413_400 + 2 * 36_400 + 52_000, invested: 17_000_000, playedDays: 22, isOpen: true, paid: { income: 52_000, own: 6_000 } });
    await invest(nextAgain, ann, team, 10);
    await expectCoinsToAddUp(rows);
    // What waited for the switch in the teams of the other stories comes with the round of a start, and not a minute later.
    await nextAgain.restart();
    const waiting = () => rows("SELECT name FROM teams t WHERE closed_at IS NULL AND (disbands_at <= $1 OR EXISTS (SELECT 1 FROM team_days WHERE team_id = t.id AND income IS NULL))", [Date.now()]);
    await expect.poll(waiting, { message: "teams with something due", timeout: 100_000 }).toEqual([]);
  },
  { leavesOff: true }
);
