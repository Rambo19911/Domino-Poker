import { DAILY_TASKS } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import type { DailyTasksView } from "../../lib/daily/dailyApi";
import { waitingRewards } from "../../lib/parcels/waiting";
import { weeklyTasks } from "../boss/weeklyTasks";

/** The day as the server tells it: which tasks are done, and which of them are paid already. A task can be claimed only after the one before it. */
function day(done: readonly number[], claimed: readonly number[] = []): DailyTasksView {
  const tasks = DAILY_TASKS.map((task) => {
    const unlocked = task.order === 1 || claimed.includes(task.order - 1);
    const [isDone, isClaimed] = [done.includes(task.order), claimed.includes(task.order)];
    return { ...task, progress: isDone ? 1 : 0, claimed: isClaimed, unlocked, claimable: unlocked && isDone && !isClaimed };
  });
  return { serverDay: "20261227", secondsUntilReset: 3_600, tasks, anyClaimable: tasks.some(({ claimable }) => claimable) };
}
const NOTHING = weeklyTasks();
const won = { progress: 1, claimable: true };

describe("what waits", () => {
  it("is nothing for a guest, before the server has answered, and when nothing is done", () => {
    expect(waitingRewards(null, null)).toEqual([]);
    expect(waitingRewards(day([]), NOTHING)).toEqual([]);
    expect(waitingRewards(day([1, 2], [1, 2]), weeklyTasks({ boss30: { progress: 1, claimed: true } }))).toEqual([]);
  });

  it("puts all the day's tasks into one small box, also those that can be claimed only after the first", () => {
    expect(waitingRewards(day([1]), NOTHING)).toEqual([{ id: "win10_medium", of: "daily", kind: "small", tasks: ["win10_medium"], coins: 2_000 }]);
    expect(waitingRewards(day([1, 2, 3, 4]), null)).toEqual([
      { id: "win10_medium win20_hard win30_epic win50_epic", of: "daily", kind: "small", tasks: ["win10_medium", "win20_hard", "win30_epic", "win50_epic"], coins: 30_000 }
    ]);
    expect(waitingRewards(day([1, 2, 3], [1]), null).map(({ tasks, coins }) => [tasks, coins])).toEqual([[["win20_hard", "win30_epic"], 12_000]]);
  });

  it("does not mind what is told of a task that is paid already", () => {
    expect(waitingRewards(day([2, 3], [1]), null).map(({ tasks }) => tasks)).toEqual([["win20_hard", "win30_epic"]]);
  });

  it("holds only what the server would pay: a task behind one that is not done stays out", () => {
    expect(waitingRewards(day([1, 3, 4]), null).map(({ tasks, coins }) => [tasks, coins])).toEqual([[["win10_medium"], 2_000]]);
    expect(waitingRewards(day([2, 3, 4]), null)).toEqual([]);
  });

  it("gives each task of the week and each boss a box of its own, the dearest last", () => {
    const week = weeklyTasks({ boss50: won, boss30: won, sp_epic50_x2: won, mp_finish_20: won });
    expect(waitingRewards(day([4, 3, 2, 1]), week).map(({ id, of, kind, coins }) => [id, of, kind, coins])).toEqual([
      ["win10_medium win20_hard win30_epic win50_epic", "daily", "small", 30_000],
      ["mp_finish_20", "weekly", "club", 40_000],
      ["sp_epic50_x2", "weekly", "casket", 100_000],
      ["boss30", "boss", "casket", 150_000],
      ["boss50", "boss", "casket", 400_000]
    ]);
  });
});
