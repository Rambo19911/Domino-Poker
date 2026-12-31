import { calculateRoundScore } from "@domino-poker/core";

/**
 * What a player is after, at any moment of a round: `needs` tricks for the bid; none any more, for it is `made`; or any there
 * is, for the bid was 0, is passed or is lost. `worthless`: it is lost, and no trick changes the player's points (a bid of 7).
 */
export type Aim = "needs" | "made" | "bidZero" | "bidPassed" | "bidLost" | "worthless";

/** `tricksLeft`: the one at hand is among them. */
export function aimOf({ bid, taken }: { readonly bid: number; readonly taken: number }, tricksLeft: number): Aim {
  if (bid === 0) return "bidZero";
  if (taken > bid) return "bidPassed";
  if (taken === bid) return "made";
  if (bid - taken <= tricksLeft) return "needs";
  return calculateRoundScore({ bid, tricksWon: taken + 1 }) > calculateRoundScore({ bid, tricksWon: taken }) ? "bidLost" : "worthless";
}
