import type { DominoTile } from "@domino-poker/core";
import { score, trickWinner } from "@domino-poker/engine";
import type { MatchReview, ReviewDecision, ReviewRound } from "@domino-poker/shared";

import { buildTrick, clampSeat } from "./playerView.ts";

/** `unknown`: nobody wrote it down. */
export type BidBy = "player" | "clockOrBot" | "unknown";

/** One round of a finished game, put together from the player's moves in it and from how it ended. */
export interface RoundFacts {
  readonly round: number;
  /** The seven tiles the player was dealt. */
  readonly dealt: readonly DominoTile[];
  /** Who led the first trick. The one after them bids first, and they last. */
  readonly lead: number;
  readonly bids: ReviewDecision["bids"];
  readonly bid: number;
  /** Who made that bid. */
  readonly bidBy: BidBy;
  /** How it ended; `null`: that was not written down. */
  readonly end: { readonly taken: number; readonly points: number } | null;
}

/** The rounds in which the player chose a tile or a bid, in order. */
export function roundsOf({ rounds, seat, decisions, playedRounds = [] }: MatchReview): RoundFacts[] {
  return Array.from({ length: rounds }, (_none, nth) => nth + 1).flatMap((round) => {
    const first = decisions.find((one) => one.round === round);
    if (first === undefined) return [];
    const whole = playedRounds.find((one) => one.round === round);
    return [
      {
        round,
        dealt: [...first.table.filter((play) => play.seat === seat).map(({ tile }) => tile), ...first.hand],
        lead: first.table[0]?.seat ?? seat,
        bids: first.bids,
        bid: first.bids[seat]!,
        bidBy: bidByOf(whole),
        end: whole === undefined ? null : endOf(whole, first.bids[seat]!, seat)
      }
    ];
  });
}

function bidByOf(whole: ReviewRound | undefined): BidBy {
  if (whole === undefined) return "unknown";
  return whole.ownBid ? "player" : "clockOrBot";
}

function endOf({ plays }: ReviewRound, bid: number, seat: number): RoundFacts["end"] {
  const taken = tricksTaken(plays)?.[seat];
  return taken === undefined ? null : { taken, points: score(bid, taken) };
}

/** How many tricks each took, by seat; `null`: the round is not there to its end. */
export function tricksTaken(plays: ReviewRound["plays"]): ReviewDecision["tricksWon"] | null {
  if (plays.length < 28) return null;
  const taken: ReviewDecision["tricksWon"] = [0, 0, 0, 0];
  for (let trick = 0; trick < 28; trick += 4) taken[clampSeat(trickTaker(plays.slice(trick, trick + 4)))] += 1;
  return taken;
}

/** Who took a whole trick. */
export const trickTaker = (trick: ReviewRound["plays"]): number =>
  trickWinner(buildTrick({ completedTricks: [], currentPlayerIndex: trick[0]!.seat, currentTrick: trick.map(({ seat, ...play }) => ({ playerIndex: seat, ...play })) }));

/** Which of the four the player was to bid, 1 to 4: who leads the first trick is the last. */
export const biddingPlace = ({ lead }: Pick<RoundFacts, "lead">, seat: number): number => ((seat - lead + 3) % 4) + 1;

/** The bids the player knew as they made theirs, by seat; `null`: not made yet. */
export function bidsKnown(facts: RoundFacts, seat: number): (number | null)[] {
  return facts.bids.map((bid, one) => (biddingPlace(facts, one) < biddingPlace(facts, seat) ? bid : null));
}
