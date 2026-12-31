import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { ENGINE, GameJudge } from "../../src/analyst/GameJudge.js";
import { LeagueReviews } from "../../src/league/LeagueReviews.js";
import { VerdictStore } from "../../src/storage/VerdictStore.js";
import { describeIfPostgres } from "../cup/pgSchema.js";
import { dayName, LeagueWorld, on } from "../league/leagueWorld.js";
import { playLeagueGame } from "../review/leagueGame.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

const [DAY_MS, TODAY] = [86_400_000, 2];
const MIDNIGHT = on(TODAY) - (on(TODAY) % DAY_MS) + DAY_MS;

describeIfPostgres("the game that somebody played in the league (real PostgreSQL)", () => {
  let world: LeagueWorld;
  beforeAll(async () => {
    world = await LeagueWorld.open();
    await world.accounts(["ann"]);
    const { groupId } = await world.placeOf("ann", on(TODAY));
    // The person at the table always presses the same backs, which not every deal leaves there.
    await world.rows("UPDATE league_groups SET seed = $1", ["5eed".repeat(16)]);
    const [store] = world.stores;
    const day = await store.openDay(groupId, dayName(TODAY));
    await store.openRun({ userId: "ann", day: day.day, groupId, lightning: true, eye: true, startedAt: on(TODAY) });
    await playLeagueGame({ load: async () => (await store.runOn("ann", day.day))!, saveRun: (save) => store.saveRun(save.end === undefined ? save : { ...save, end: { ...save.end, at: MIDNIGHT - 5_000 } }) }, day);
  });
  afterAll(() => world.close());

  it("is judged round by round once its day is over, and never before", async () => {
    let now = MIDNIGHT - 1;
    const verdicts = new VerdictStore(world.storage);
    const reviews = { review: async () => Promise.reject(new Error("it is no game of the rooms")) };
    const judge = new GameJudge({ store: verdicts, reviews, league: new LeagueReviews({ store: world.stores[0], clock: () => now }), isOn: () => true, clock: () => now, log: () => undefined });
    expect(await judge.next()).toBeUndefined();

    now = MIDNIGHT;
    const ids: string[] = [];
    for (let job = await judge.next(); job !== undefined; job = await judge.next()) {
      ids.push(job.id);
      await judge.save(job.id, { bids: [], moves: [] });
    }
    const matchId = `league:${dayName(TODAY)}`;
    expect(ids).toEqual([1, 2, 3, 4, 5, 6, 7].map((round) => `${matchId}/0/${round}`));
    expect(await verdicts.findVerdict(matchId, "ann")).toEqual({ engine: ENGINE, state: "done", attempts: 1, rounds: 7, lost: 0, findings: { bids: [], moves: [] } });
  });
});
