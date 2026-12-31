import { ANALYST_CONFIG } from "@domino-poker/shared";

import type { WeekTotal } from "../storage/VerdictStore.js";

export interface RankedTotal extends WeekTotal {
  /** From 1. */
  readonly place: number;
  /** Points lost a round, drawn towards the mean. */
  readonly score: number;
}

const { leastRounds, pullRounds, meanRounds, firstMean } = ANALYST_CONFIG;

/** Points lost a round by everybody, a round of anybody weighing the same. `before`: the week before. */
export function meanOf(week: readonly WeekTotal[], before: readonly WeekTotal[]): number {
  const enough = [week, before].map(sumOf).find(({ rounds }) => rounds >= meanRounds);
  return enough === undefined ? firstMean : enough.lost / enough.rounds;
}

function sumOf(totals: readonly WeekTotal[]): { readonly rounds: number; readonly lost: number } {
  return totals.reduce((sum, { rounds, lost }) => ({ rounds: sum.rounds + rounds, lost: sum.lost + lost }), { rounds: 0, lost: 0 });
}

/** Those with rounds enough, best first. Among equals who has played more, then by account, so that nobody changes places by chance. */
export function rankWeek(totals: readonly WeekTotal[], mean: number): readonly RankedTotal[] {
  return totals
    .filter(({ rounds }) => rounds >= leastRounds)
    .map((total) => ({ ...total, score: (total.lost + pullRounds * mean) / (total.rounds + pullRounds) }))
    .sort((a, b) => a.score - b.score || b.rounds - a.rounds || (a.userId < b.userId ? -1 : 1))
    .map((total, index) => ({ ...total, place: index + 1 }));
}
