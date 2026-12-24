"use client";

import { useTaskBoard, type TaskBoardApi } from "../daily/useTaskBoard";
import { apiClaimWeeklyTask, apiWeeklyTasks, type WeeklyClaimView, type WeeklyTasksView } from "./weeklyApi";

const API: TaskBoardApi<WeeklyTasksView, WeeklyClaimView> = { load: apiWeeklyTasks, claim: apiClaimWeeklyTask };

/** The weekly tasks, the boss challenges among them. */
export function useWeeklyTasks(getToken: () => string | undefined, enabled: boolean, refreshSignal = 0) {
  return useTaskBoard(API, getToken, enabled, refreshSignal);
}
