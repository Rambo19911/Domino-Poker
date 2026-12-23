import { STATS_WEEKS, type AdvancedStats, type GameTally } from "@domino-poker/shared";

import { WEEK_MS, type BidStatsRow, type GameMode, type WeekResultsRow } from "../storage/PlayerStatsStore.js";

/** 1970-01-05, the first Monday there is. */
const FIRST_MONDAY = 4 * 24 * 60 * 60 * 1000;

/** The Monday, 00:00 UTC, of the oldest week the statistics tell of at `now`. */
export function firstStatsWeek(now: number): number {
  const thisWeek = Math.floor((now - FIRST_MONDAY) / WEEK_MS) * WEEK_MS + FIRST_MONDAY;
  return thisWeek - (STATS_WEEKS - 1) * WEEK_MS;
}

/** `results`: counted from `firstWeek`, as `firstStatsWeek` gives it. */
export function advancedStats(bids: readonly BidStatsRow[], results: readonly WeekResultsRow[], firstWeek: number): AdvancedStats {
  const bidsOf = (mode: GameMode) =>
    Array.from({ length: 8 }, (_, bid) => {
      const row = bids.find((each) => each.mode === mode && each.bid === bid);
      return { played: row?.played ?? 0, made: row?.made ?? 0 };
    });
  const sum = (belongs: (row: WeekResultsRow) => boolean): GameTally =>
    results.filter(belongs).reduce((total, row) => ({ games: total.games + row.games, wins: total.wins + row.wins }), { games: 0, wins: 0 });
  const against = (difficulty: WeekResultsRow["difficulty"]): GameTally => sum((row) => row.difficulty === difficulty && row.variant === null);

  return {
    bids: { sp: bidsOf("sp"), mp: bidsOf("mp") },
    weeks: Array.from({ length: STATS_WEEKS }, (_, week) => ({
      start: firstWeek + week * WEEK_MS,
      sp: sum((row) => row.week === week && row.mode === "sp"),
      mp: sum((row) => row.week === week && row.mode === "mp")
    })),
    bots: { medium: against("medium"), hard: against("hard"), epic: against("epic"), bosses: sum((row) => row.variant === "weekly_bosses") }
  };
}
