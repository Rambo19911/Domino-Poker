import { describe, expect, it } from "vitest";

import { bossArenaView } from "../../lib/boss/bossArena";
import { weeklyTasks } from "./weeklyTasks";

/** What each viewer of the Boss Arena is shown of its two challenges, from the weekly tasks the server sends. */
describe("the arena's view of the weekly tasks", () => {
  it("shows a guest the two challenges and their rewards, with nobody's progress", () => {
    expect(bossArenaView("guest", null)).toEqual({
      challenges: [
        { id: "boss30", rounds: 30, reward: 150_000, progress: null, status: "guest" },
        { id: "boss50", rounds: 50, reward: 400_000, progress: null, status: "guest" }
      ],
      claimable: false
    });
  });

  it("says nothing of an account's progress until it has come", () => {
    for (const viewer of ["loading", "account"] as const) {
      const view = bossArenaView(viewer, null);
      expect(view.challenges.map(({ rounds, status, progress }) => [rounds, status, progress])).toEqual([[30, "unknown", null], [50, "unknown", null]]);
      expect(view.claimable).toBe(false);
    }
  });

  it("tells a challenge not started, one going on, one won, and one paid apart", () => {
    const status = (state: Parameters<typeof weeklyTasks>[0]) => bossArenaView("account", weeklyTasks(state)).challenges.map((challenge) => challenge.status);
    expect(status({})).toEqual(["notStarted", "notStarted"]);
    expect(status({ boss30: { progress: 1, threshold: 3 } })).toEqual(["inProgress", "notStarted"]);
    expect(status({ boss30: { progress: 1, claimable: true } })).toEqual(["claimable", "notStarted"]);
    expect(status({ boss30: { progress: 1, claimed: true }, boss50: { progress: 1, claimable: true } })).toEqual(["claimed", "claimable"]);
  });

  it("shows the progress, the rounds and the reward the server sent, and none of the other weekly tasks", () => {
    const { challenges } = bossArenaView("account", weeklyTasks({ boss50: { progress: 2, threshold: 5, rewardCoins: 7 } }));
    expect(challenges).toHaveLength(2);
    expect(challenges[1]).toEqual({ id: "boss50", rounds: 50, reward: 7, progress: { done: 2, of: 5 }, status: "inProgress" });
  });

  it("waits to be claimed only for a boss reward, not for another weekly one", () => {
    expect(bossArenaView("account", weeklyTasks({ sp_epic50_x2: { progress: 2, claimable: true } })).claimable).toBe(false);
    expect(bossArenaView("account", weeklyTasks({ boss50: { progress: 1, claimable: true } })).claimable).toBe(true);
  });
});
