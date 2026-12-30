import { rounded, type Findings, type MoveReason } from "./gameAnalysis.ts";
import { isFault } from "./gameView.ts";

/** Something the player did wrong more than once: bid too low or too high, or played tiles for the same reason. */
export interface Habit {
  readonly kind: "bidLow" | "bidHigh" | MoveReason["kind"];
  readonly times: number;
  /** What those choices cost, in points. */
  readonly points: number;
}

const HABIT_FROM = 2;

/** What repeats in one game or in several, the costliest first. A choice that was good enough is no part of it. */
export function habitsOf(games: readonly Findings[]): Habit[] {
  const habits = new Map<Habit["kind"], Habit>();
  const note = (kind: Habit["kind"], loss: number): void => {
    const { times, points } = habits.get(kind) ?? { times: 0, points: 0 };
    habits.set(kind, { kind, times: times + 1, points: rounded(points + loss, 10) });
  };
  for (const { bids, moves } of games) {
    for (const { bid, best, loss, grade } of bids) if (isFault(grade)) note(best > bid ? "bidLow" : "bidHigh", loss);
    for (const { reasons, loss, grade } of moves) if (isFault(grade)) for (const { kind } of reasons) note(kind, loss);
  }
  return [...habits.values()].filter(({ times }) => times >= HABIT_FROM).sort((one, other) => other.points - one.points);
}
