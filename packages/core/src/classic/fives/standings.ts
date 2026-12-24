import { seatsFrom } from "../seats";
import type { Seat, Totals } from "../types";

/**
 * The places at the match's end, first place first: by total, and of equal totals the one reached
 * earlier. Seats that never scored keep the turn order from the last round's leader.
 */
export function fivesStandings(totals: Totals, scoredAt: Totals, lastLead: Seat): readonly Seat[] {
  return seatsFrom(lastLead).sort((a, b) => totals[b] - totals[a] || scoredAt[a] - scoredAt[b]);
}
