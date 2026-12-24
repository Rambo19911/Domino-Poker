import { rounded, type BidReason, type Findings, type MoveReason } from "./gameAnalysis";

/** Something the player did wrong more than once. */
export interface Habit {
  readonly kind: BidReason["kind"] | MoveReason["kind"];
  /** Whether it was in bidding or in playing. */
  readonly choice: "bid" | "move";
  readonly times: number;
  /** In how many of the games. */
  readonly games: number;
  /** What the choices it was a reason of cost, in points. */
  readonly points: number;
}

const HABIT_FROM = 2;

/** What repeats in one game or in several, the costliest first. */
export function habitsOf(games: readonly Findings[]): Habit[] {
  const habits = new Map<string, Habit>();
  for (const { bids, moves } of games) {
    const inGame = new Set<string>();
    const note = (choice: Habit["choice"], kind: Habit["kind"], loss: number): void => {
      const key = `${choice}:${kind}`;
      const { times, games: before, points } = habits.get(key) ?? { times: 0, games: 0, points: 0 };
      habits.set(key, { kind, choice, times: times + 1, games: before + (inGame.has(key) ? 0 : 1), points: rounded(points + loss, 10) });
      inGame.add(key);
    };
    for (const { reasons, loss } of bids) for (const { kind } of reasons) note("bid", kind, loss);
    for (const { reasons, loss } of moves) for (const { kind } of reasons) note("move", kind, loss);
  }
  return [...habits.values()].filter(({ times }) => times >= HABIT_FROM).sort((one, other) => other.points - one.points);
}
