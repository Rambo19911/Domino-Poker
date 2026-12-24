"use client";

import { useTaskBoard, type TaskBoardApi } from "./useTaskBoard";
import { apiClaimDailyTask, apiDailyTasks, type DailyClaimView, type DailyTasksView } from "./dailyApi";

const API: TaskBoardApi<DailyTasksView, DailyClaimView> = { load: apiDailyTasks, claim: apiClaimDailyTask };

/** The daily tasks. */
export function useDailyTasks(getToken: () => string | undefined, enabled: boolean, refreshSignal = 0) {
  return useTaskBoard(API, getToken, enabled, refreshSignal);
}
