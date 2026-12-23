import { WEEKLY_TASKS, type WeeklyTask } from "@domino-poker/shared";

import type { WeeklyTasksView } from "../weekly/weeklyApi";

/**
 * The Boss Arena's challenges, made from the server's weekly tasks. The arena,
 * the row in the tasks dialog and the mark in the lobby all read this one view.
 */

/** Who looks at the arena: a guest, an account whose tasks have come, or one still on its way. */
export type ArenaViewer = "guest" | "loading" | "account";

export type ChallengeStatus =
  /** Nobody's progress is kept: the challenge can be played, and earns nothing. */
  | "guest"
  /** The account's progress has not come yet: nothing is said of it. */
  | "unknown"
  | "notStarted"
  | "inProgress"
  | "claimable"
  | "claimed";

export interface BossChallenge {
  /** The server's id of the task the reward is claimed by. */
  readonly id: string;
  readonly rounds: number;
  readonly reward: number;
  /** How many of the games it takes are won; null where nobody's are counted. */
  readonly progress: { readonly done: number; readonly of: number } | null;
  readonly status: ChallengeStatus;
}

export interface BossArenaView {
  readonly challenges: readonly BossChallenge[];
  /** Some challenge's reward waits to be claimed. */
  readonly claimable: boolean;
}

type BossTask = Pick<WeeklyTask, "id" | "variant" | "threshold" | "rewardCoins"> & { readonly exactRounds: number };

/** Whether a weekly task is played against the bosses, and so belongs to the arena. */
export function isBossTask<Task extends Pick<WeeklyTask, "variant" | "exactRounds">>(task: Task): task is Task & { readonly exactRounds: number } {
  return task.variant === "weekly_bosses" && task.exactRounds !== undefined;
}

export function bossArenaView(viewer: ArenaViewer, weekly: WeeklyTasksView | null): BossArenaView {
  if (viewer !== "account" || weekly === null) {
    const status = viewer === "guest" ? "guest" : "unknown";
    const catalogue: readonly WeeklyTask[] = WEEKLY_TASKS;
    return { challenges: catalogue.filter(isBossTask).map((task) => challengeOf(task, null, status)), claimable: false };
  }
  const challenges = weekly.tasks
    .filter(isBossTask)
    .map((task) => challengeOf(task, { done: task.progress, of: task.threshold }, statusOf(task)));
  return { challenges, claimable: challenges.some((challenge) => challenge.status === "claimable") };
}

function challengeOf(task: BossTask, progress: BossChallenge["progress"], status: ChallengeStatus): BossChallenge {
  return { id: task.id, rounds: task.exactRounds, reward: task.rewardCoins, progress, status };
}

function statusOf(task: { readonly claimed: boolean; readonly claimable: boolean; readonly progress: number }): ChallengeStatus {
  if (task.claimed) return "claimed";
  if (task.claimable) return "claimable";
  return task.progress > 0 ? "inProgress" : "notStarted";
}
