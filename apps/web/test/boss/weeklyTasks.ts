import { WEEKLY_TASKS, type WeeklyTask, type WeeklyTaskId } from "@domino-poker/shared";

import type { WeeklyTasksView, WeeklyTaskView } from "../../lib/weekly/weeklyApi";

export type TaskChanges = Partial<Record<WeeklyTaskId, Partial<WeeklyTaskView>>>;

/** The weekly tasks as the server sends them for an account that has done nothing yet, with the given tasks changed. */
export function weeklyTasks(changes: TaskChanges = {}, secondsUntilReset = 4 * 86_400 + 6 * 3_600): WeeklyTasksView {
  const catalogue: readonly WeeklyTask[] = WEEKLY_TASKS;
  const tasks = catalogue.map((task): WeeklyTaskView => ({ ...task, progress: 0, claimed: false, claimable: false, ...changes[task.id as WeeklyTaskId] }));
  return { serverWeek: "20261221", secondsUntilReset, tasks, anyClaimable: tasks.some((task) => task.claimable) };
}
