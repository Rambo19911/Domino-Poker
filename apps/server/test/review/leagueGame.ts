import { expect } from "vitest";

import type { FinishedLeagueRun, LeagueDay, RunSave } from "../../src/league/LeagueStore.js";
import type { LeagueTableView } from "../../src/league/LeagueTable.js";
import { helpIn, isPersonsTurn, TableWorld, type RunKeeper } from "../league/tableWorld.js";

export interface PlayedLeagueGame {
  readonly run: FinishedLeagueRun;
  /** Each view in which the person was to bid or to play a tile, as they left it: with all the help they had taken. */
  readonly turns: readonly LeagueTableView[];
  /** The last view of each round. */
  readonly ends: readonly LeagueTableView[];
}

/** Plays a run to its end at a real table, by somebody who takes all the help there is. */
export async function playLeagueGame(keeper: RunKeeper, day: LeagueDay): Promise<PlayedLeagueGame> {
  const world = new TableWorld(keeper, day, helpIn);
  await world.reopen();
  await world.play();
  expect(world.losses).toEqual([]);
  const views = world.seen.map(({ view }) => view);
  const turns = views.filter((view, at) => isPersonsTurn(view) && views[at + 1]?.turnId !== view.turnId);
  const run = await keeper.load();
  if (run.state !== "finished") throw new Error("the game is not over");
  return { run, turns, ends: views.filter(({ phase, completedTricks }) => phase === "roundEnd" && completedTricks.length === 7) };
}

/** The run of a store, whose game ends at `endsAt`: the table has a clock of its own. */
export const endingAt = (keeper: RunKeeper, endsAt: number): RunKeeper => ({
  load: () => keeper.load(),
  saveRun: (save: RunSave) => keeper.saveRun(save.end === undefined ? save : { ...save, end: { ...save.end, at: endsAt } })
});
