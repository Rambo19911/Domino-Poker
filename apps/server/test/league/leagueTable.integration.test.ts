import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { describeIfPostgres } from "../cup/pgSchema.js";
import { dayName, LeagueWorld } from "./leagueWorld.js";
import { TableWorld } from "./tableWorld.js";

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 });

let world: LeagueWorld;

describeIfPostgres("a table of the league on two servers (real PostgreSQL)", () => {
  beforeAll(async () => {
    world = await LeagueWorld.open();
    await world.accounts(["ann"]);
  });
  afterAll(() => world.close());

  it("whoever goes on with the run closes the other's table, and the game is played to its end once", async () => {
    const { groupId } = await world.start("ann", 0);
    const day = await world.stores[0].openDay(groupId, dayName(0));
    const [one, other] = world.stores.map(
      (store) => new TableWorld({ load: () => world.start("ann", 0, store), saveRun: (save) => store.saveRun(save) }, day)
    ) as [TableWorld, TableWorld];

    await one.reopen();
    await one.play(({ view }) => view.currentRound === 3);
    const { length } = one.seen;
    await other.reopen();
    await other.play(({ view }) => view.currentRound === 4);
    // The first server knows nothing of it, and its next save is refused.
    await one.play(() => one.losses.length > 0);
    expect(one.losses).toEqual([undefined]);
    expect(one.seen.slice(length).every(({ view }) => view.currentRound === 3)).toBe(true);

    await one.play();
    const [run] = await world.rows("SELECT state, points, rev, finished_at, actions FROM league_runs");
    expect(run).toMatchObject({ state: "finished", points: one.view.players[0]!.totalScore, rev: 224 });
    expect(JSON.parse(String(run!.actions))).toHaveLength(224);

    await other.play();
    expect(other.view).toStrictEqual(one.view);
    expect(await world.rows("SELECT rev FROM league_runs")).toEqual([{ rev: 224 }]);
  });
});
