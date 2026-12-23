/** The advanced statistics (`GET /stats/advanced`): what comes with the last level of the Sage. */
import { z } from "zod";

/** How many weeks the win rate is told for, this one included. */
export const STATS_WEEKS = 12;

/** A finish that counts as won: 1st or 2nd place, as in the free statistics and the tasks. */
const tallySchema = z.strictObject({ games: z.int().nonnegative(), wins: z.int().nonnegative() });

/** By bid, 0 to 7: in how many rounds it was made, and in how many of them exactly that many tricks were taken. */
const bidsSchema = z.array(z.strictObject({ played: z.int().nonnegative(), made: z.int().nonnegative() })).length(8);

export const advancedStatsSchema = z.strictObject({
  bids: z.strictObject({ sp: bidsSchema, mp: bidsSchema }),
  /** The oldest first, the current one last. `start`: its Monday, 00:00 UTC, in ms. */
  weeks: z.array(z.strictObject({ start: z.int(), sp: tallySchema, mp: tallySchema })).length(STATS_WEEKS),
  /** Single player, over all time. Boss games are only here, not in `epic`. */
  bots: z.strictObject({ medium: tallySchema, hard: tallySchema, epic: tallySchema, bosses: tallySchema })
});

export type AdvancedStats = z.infer<typeof advancedStatsSchema>;
export type GameTally = z.infer<typeof tallySchema>;
