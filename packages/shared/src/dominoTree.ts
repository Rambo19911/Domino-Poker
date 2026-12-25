import { TREE_FRUITS_KEPT, TREE_STEPS, type TreeStep } from "./economy.js";

/** An account's tree as the page shows it. */
export interface TreeView {
  /** 0: nothing is planted. */
  readonly step: 0 | 1 | 2 | 3 | 4 | 5;
  /** All of them, also those before the tree was planted. */
  readonly playedDays: number;
  /** The fruit to collect, the oldest first; at most `TREE_FRUITS_KEPT`. */
  readonly waiting: readonly { readonly day: string; readonly coins: number }[];
  readonly playedToday: boolean;
}

interface TreeAnswer {
  readonly balance: number;
  readonly tree: TreeView;
}

/** `POST /daily/tree/grow`. */
export type TreeGrowAnswer = TreeAnswer;

/** `POST /daily/tree/collect`. */
export interface TreeCollectAnswer extends TreeAnswer {
  /** What this request was paid, the oldest first. */
  readonly paid: TreeView["waiting"];
}

/** What is known of an account's tree. A day is a UTC day as `yyyymmdd`. */
export interface TreeRecord {
  /** The days with a finished game since the tree is in the game, the oldest first. */
  readonly playedDays: readonly string[];
  /** When each step was bought (ms). */
  readonly steps: readonly number[];
  /** The days whose fruit was collected. */
  readonly collected: readonly string[];
  readonly now: number;
}

/** In how many played days a step (1-5) gives back its price, by what it adds to each fruit. */
export function paybackDays(step: number): number {
  const { price, fruit } = stepOf(step);
  const before = step === 1 ? 0 : stepOf(step - 1).fruit;
  return Math.ceil(price / (fruit - before));
}

export function treeView({ playedDays, steps, collected, now }: TreeRecord): TreeView {
  const waiting = playedDays
    .slice(-TREE_FRUITS_KEPT)
    // A fruit is worth the step the tree had at the end of its day.
    .map((day) => ({ day, step: steps.filter((boughtAt) => utcDay(boughtAt) <= day).length }))
    .filter(({ day, step }) => step > 0 && !collected.includes(day))
    .map(({ day, step }) => ({ day, coins: stepOf(step).fruit }));
  return {
    // The ledger takes each of the five steps once.
    step: steps.length as TreeView["step"],
    playedDays: playedDays.length,
    waiting,
    playedToday: playedDays.includes(utcDay(now))
  };
}

function stepOf(step: number): TreeStep {
  const found = TREE_STEPS[step - 1];
  if (found === undefined) throw new RangeError("The tree has no such step.");
  return found;
}

/** `yyyymmdd`, so that a later day is also the greater text. */
function utcDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10).replaceAll("-", "");
}
