import { loadoutPlace, parcelThing, type Parcel, type ParcelThing } from "@domino-poker/shared";

import { isBossTask } from "../boss/bossArena";
import type { DailyTasksView, DailyTaskView } from "../daily/dailyApi";
import type { WeeklyTasksView, WeeklyTaskView } from "../weekly/weeklyApi";
import { parcelKind, type ParcelKind } from "./parcelKind";
import type { Saying } from "./saying";

interface Waiting {
  /** The server's name for it. */
  readonly id: string;
  readonly kind: ParcelKind;
  /** As the page knows it. What is paid the server says. */
  readonly coins: number;
  /** Those that have one are paid in this order only. Their boxes look alike, and whichever is pressed, the first of them is paid. */
  readonly turn?: number;
}

/** Of a task that is done: what kind of task it is says who pays it, and what is written over its coins. */
export interface TaskReward extends Waiting {
  readonly of: "daily" | "weekly" | "boss";
}

/** Laid ready by the server, which says what it is for. */
export interface LaidReward extends Waiting {
  readonly of: "parcel";
  readonly says: Saying;
  /** What the player can put on or show now; null for coins, and for a thing that only works. */
  readonly thing: ParcelThing | null;
}

/** A reward that has been earned and not taken. Each has a box of its own in the lobby. */
export type WaitingReward = TaskReward | LaidReward;

/** Everything that waits, in the order it stands in: what is paid by turns, then the dearest last, and at the end what stays with the player. */
export function waitingRewards(daily: DailyTasksView | null, weekly: WeeklyTasksView | null, laid: readonly LaidReward[]): readonly WaitingReward[] {
  return [...rewardsOfDay(daily?.tasks ?? []), ...(weekly?.tasks ?? []).filter(({ claimable }) => claimable).map(rewardOfWeek), ...laid].sort(byWorth);
}

export const laidReward = ({ ref, kind, coins, item }: Parcel, says: Saying): LaidReward => ({
  id: ref,
  of: "parcel",
  kind,
  coins,
  says,
  thing: item === null ? null : wearable(parcelThing(item))
});

const wearable = (thing: ParcelThing | undefined): ParcelThing | null =>
  thing !== undefined && (thing.kind === "trophy" || loadoutPlace(thing.kind) !== undefined) ? thing : null;

const worthOf = ({ kind, coins, turn }: WaitingReward): number => {
  if (kind === "egg") return Number.MAX_SAFE_INTEGER;
  return turn === undefined ? coins : 0;
};
export const byWorth = (one: WaitingReward, other: WaitingReward): number => worthOf(one) - worthOf(other);

/**
 * A task of the day can be claimed only after the one before it, so the server calls only the first of them claimable:
 * those that are done right behind it wait as well.
 */
function rewardsOfDay(tasks: readonly DailyTaskView[]): readonly TaskReward[] {
  const first = tasks.findIndex(({ claimable }) => claimable);
  if (first === -1) return [];
  const end = tasks.findIndex(({ progress }, nth) => nth > first && progress < 1);
  return tasks.slice(first, end === -1 ? undefined : end).map(({ id, order, rewardCoins }) => ({ id, of: "daily", kind: "small", coins: rewardCoins, turn: order }));
}

function rewardOfWeek(task: WeeklyTaskView): TaskReward {
  const { id, rewardCoins: coins } = task;
  return { id, of: isBossTask(task) ? "boss" : "weekly", kind: parcelKind({ coins }), coins };
}
