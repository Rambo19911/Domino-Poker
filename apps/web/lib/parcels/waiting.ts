import { isBossTask } from "../boss/bossArena";
import type { DailyTasksView, DailyTaskView } from "../daily/dailyApi";
import type { WeeklyTasksView, WeeklyTaskView } from "../weekly/weeklyApi";
import { parcelKind, type ParcelKind } from "./parcelKind";

/** A reward that has been earned and not taken: one box in the lobby. */
export interface WaitingReward {
  /** The same as long as the same is in it. */
  readonly id: string;
  /** What it was earned with. */
  readonly of: "daily" | "weekly" | "boss";
  readonly kind: ParcelKind;
  /** The server's tasks that pay it, in the order they are claimed in. */
  readonly tasks: readonly string[];
  /** As the page knows it. What is paid the server says. */
  readonly coins: number;
}

/** Everything that waits, the dearest last. */
export function waitingRewards(daily: DailyTasksView | null, weekly: WeeklyTasksView | null): readonly WaitingReward[] {
  return [...rewardOfDay(daily?.tasks ?? []), ...(weekly?.tasks ?? []).filter(({ claimable }) => claimable).map(rewardOfWeek)].sort((a, b) => a.coins - b.coins);
}

/**
 * The day's tasks are one small box, however much is in it. Each can be claimed only after the one before it, so the
 * server calls only the first of them claimable: those that are done right behind it can be had in the same breath.
 */
function rewardOfDay(tasks: readonly DailyTaskView[]): readonly WaitingReward[] {
  const first = tasks.findIndex(({ claimable }) => claimable);
  if (first === -1) return [];
  const end = tasks.findIndex(({ progress }, nth) => nth > first && progress < 1);
  const done = tasks.slice(first, end === -1 ? undefined : end);
  const ids = done.map(({ id }) => id);
  return [{ id: ids.join(" "), of: "daily", kind: "small", tasks: ids, coins: done.reduce((sum, { rewardCoins }) => sum + rewardCoins, 0) }];
}

function rewardOfWeek(task: WeeklyTaskView): WaitingReward {
  const { id, rewardCoins: coins } = task;
  return { id, of: isBossTask(task) ? "boss" : "weekly", kind: parcelKind({ coins }), tasks: [id], coins };
}
