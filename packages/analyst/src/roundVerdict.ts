import type { MatchReview } from "@domino-poker/shared";
import { sameMove } from "@domino-poker/engine";

import { decideAsBot } from "./bots.ts";
import { choicesOf, type Choice } from "./gameAnalysis.ts";
import { toBotMove } from "./playerView.ts";
import { EFFORT_FOR_TWO, lostToBid, lostToMove, viewAtBid, viewAtMove } from "./reviewEngine.ts";
import { roundsOf } from "./rounds.ts";

/**
 * How well one person played a round that is over, measured by one judge: Epic, that plays for its own bid. It is asked at the
 * same place and with the same knowledge what it would do, and where that is something else, both are played out and compared.
 * Whoever plays as it does gave nothing away, and so did who found something better. Heavy: a second or so for each choice.
 */
export interface RoundVerdict {
  /** How many choices were looked at. */
  readonly choices: number;
  /** Points given away in all of them, against what the judge would have done; to a tenth. */
  readonly lost: number;
}

export interface HowToJudge {
  /** At most so many choices of the round; all if left out. */
  readonly most?: number;
  /** Where to begin, the bid being 0 and the tiles 1 to 7: from there on, and after the last tile from the bid again. */
  readonly from?: number;
  /** Waited for after each choice: there the thread hears its messages. */
  readonly pause?: () => unknown;
  readonly effort?: typeof EFFORT_FOR_TWO;
}

/** The bid, and the tiles where the rules allowed more than one. What the clock or a bot chose is none of the person's. */
export async function judgeRound(review: MatchReview, round: number, { most, from = 0, pause = () => undefined, effort }: HowToJudge = {}): Promise<RoundVerdict> {
  const steps = (choice: Choice): number => (placeOf(review, choice) - from + PLACES) % PLACES;
  const choices = ownChoices(review, round)
    .sort((one, other) => steps(one) - steps(other))
    .slice(0, most);
  let lost = 0;
  for (const choice of choices) {
    lost += choice.kind === "bid" ? lostInBid(review, round, effort) : lostInMove(review, choice.index, effort);
    await pause();
  }
  return { choices: choices.length, lost: Math.round(lost * 10) / 10 };
}

/** The bid and seven tiles. */
const PLACES = 8;
const placeOf = ({ decisions }: MatchReview, choice: Choice): number => (choice.kind === "bid" ? 0 : decisions[choice.index]!.trick);

function ownChoices(review: MatchReview, round: number): Choice[] {
  const madeBid = roundsOf(review).some((one) => one.round === round && one.bidBy === "player");
  return choicesOf(review).filter((choice) => (choice.kind === "bid" ? choice.round === round && madeBid : review.decisions[choice.index]!.round === round));
}

function lostInBid(review: MatchReview, round: number, effort?: typeof EFFORT_FOR_TWO): number {
  const { bid } = decideAsBot(viewAtBid(review, round), "epic");
  return bid === roundsOf(review).find((one) => one.round === round)!.bid ? 0 : lostToBid(review, round, bid!, effort);
}

function lostInMove(review: MatchReview, index: number, effort?: typeof EFFORT_FOR_TWO): number {
  const { played, table } = review.decisions[index]!;
  const { move } = decideAsBot(viewAtMove(review, index), "epic");
  return sameMove(move!, toBotMove({ playerIndex: review.seat, ...played }, table.length % 4 === 0)) ? 0 : lostToMove(review, index, move!, effort);
}
