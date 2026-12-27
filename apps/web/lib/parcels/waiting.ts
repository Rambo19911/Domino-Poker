import { isBossTask } from "../boss/bossArena";
import type { DailyTasksView, DailyTaskView } from "../daily/dailyApi";
import type { WeeklyTasksView, WeeklyTaskView } from "../weekly/weeklyApi";
import { parcelKind, type ParcelKind } from "./parcelKind";

/** A reward that has been earned and not taken. Each has a box of its own in the lobby. */
export interface WaitingReward {
  /** The server's name for it. */
  readonly id: string;
  /** What it was earned with: that says who pays it, and what is written over its coins. */
  readonly of: "daily" | "weekly" | "boss";
  readonly kind: ParcelKind;
  /** As the page knows it. What is paid the server says. */
  readonly coins: number;
  /** Those that have one are paid in this order only. Their boxes look alike, and whichever is pressed, the first of them is paid. */
  readonly turn?: number;
}

/** Everything that waits, in the order it stands in: what is paid by turns, and then the dearest last. */
export function waitingRewards(daily: DailyTasksView | null, weekly: WeeklyTasksView | null): readonly WaitingReward[] {
  return [...rewardsOfDay(daily?.tasks ?? []), ...(weekly?.tasks ?? []).filter(({ claimable }) => claimable).map(rewardOfWeek)].sort(byWorth);
}

const worthOf = ({ coins, turn }: WaitingReward): number => (turn === undefined ? coins : 0);
export const byWorth = (one: WaitingReward, other: WaitingReward): number => worthOf(one) - worthOf(other);

/**
 * A task of the day can be claimed only after the one before it, so the server calls only the first of them claimable:
 * those that are done right behind it wait as well.
 */
function rewardsOfDay(tasks: readonly DailyTaskView[]): readonly WaitingReward[] {
  const first = tasks.findIndex(({ claimable }) => claimable);
  if (first === -1) return [];
  const end = tasks.findIndex(({ progress }, nth) => nth > first && progress < 1);
  return tasks.slice(first, end === -1 ? undefined : end).map(({ id, order, rewardCoins }) => ({ id, of: "daily", kind: "small", coins: rewardCoins, turn: order }));
}

function rewardOfWeek(task: WeeklyTaskView): WaitingReward {
  const { id, rewardCoins: coins } = task;
  return { id, of: isBossTask(task) ? "boss" : "weekly", kind: parcelKind({ coins }), coins };
}
