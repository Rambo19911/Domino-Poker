import { matchReviewSchema, type MatchReview } from "@domino-poker/shared";

import type { MoveReason } from "../../lib/review/gameAnalysis";
import { unpackReview } from "../../lib/review/packedReview";

/**
 * A position made by hand. The last tile is played by the player at seat 0, and is the one to look at.
 * A tile is its two numbers, and a third is the one it was called by. The rules check every tile.
 */
export interface Position {
  readonly why: string;
  /** Who led the first trick. */
  readonly lead: number;
  /** One digit a seat. */
  readonly bids: string;
  readonly hand: string;
  /** Trick by trick. */
  readonly plays: string;
  /** Tiles that lie face up: how many tiles had been played when the player first saw it, then the seat and the tile. */
  readonly revealed?: string;
}

export interface ObviousMistake extends Position {
  /** Any of these is right. */
  readonly better: readonly string[];
  /** Among the reasons told. */
  readonly kind: MoveReason["kind"];
}

/** The player has led 0-0 and 1-1 and taken both tricks; no trump is left. */
const NO_TRUMPS_LEFT = "00 12 13 14  11 01 15 16";
/** The same for the player to the left, who leads again. */
const TRUMPS_GONE = "00 12 13 01  11 14 15 16";
/** The player to the left goes on to take the first five. */
const LEFT_WINS_FIVE = `${TRUMPS_GONE}  55 45 35 25  66 56 46 36  44 34 24 04`;
/** The player goes on to take every trick with a double. */
const SIX_TAKEN = `${NO_TRUMPS_LEFT}  55 45 35 25  66 56 46 36  44 34 24 04`;

/** The last tile is plainly wrong. */
export const OBVIOUS_MISTAKES: readonly ObviousMistake[] = [
  { why: "needs one trick and throws 1-1 under 0-0", lead: 1, bids: "1311", hand: "11 01 23 24 34 02 25", plays: "00 12 13 11", better: ["01"], kind: "trumpWasted" },
  { why: "needs one trick and throws 1-5 under 1-1", lead: 1, bids: "1231", hand: "15 01 23 24 34 02 35", plays: "16 11 12 15", better: ["01"], kind: "trumpWasted" },
  { why: "needs one trick, last to play, and does not take it", lead: 1, bids: "1321", hand: "01 16 55 25 02 03 23", plays: `${TRUMPS_GONE}  565 45 35 25`, better: ["55"], kind: "neededTrickMissed" },
  { why: "needs one trick and does not lead the tile that cannot lose", lead: 0, bids: "3111", hand: "00 11 55 02 23 24 03", plays: `${NO_TRUMPS_LEFT}  233`, better: ["55"], kind: "aceNotLed" },
  { why: "needs one trick and calls 0-6 by the wrong number", lead: 0, bids: "3111", hand: "00 11 06 23 24 25 03", plays: `${NO_TRUMPS_LEFT}  066`, better: ["060"], kind: "otherNumber" },
  { why: "needs none and calls 0-6 by the number that takes the trick", lead: 0, bids: "2221", hand: "00 11 06 23 24 35 02", plays: `${NO_TRUMPS_LEFT}  060`, better: ["066", "022", "020", "232", "233", "242", "244", "353", "355"], kind: "extraTrickTaken" },
  { why: "needs none and leads a double", lead: 0, bids: "2221", hand: "00 11 44 02 23 25 03", plays: `${NO_TRUMPS_LEFT}  44`, better: ["022", "020", "232", "233", "252", "255", "033", "030"], kind: "extraTrickTaken" },
  { why: "needs every trick and leads the one tile that can lose", lead: 0, bids: "7000", hand: "00 11 55 66 44 06 45", plays: `${NO_TRUMPS_LEFT}  454`, better: ["55", "66", "44", "060"], kind: "aceNotLed" },
  { why: "needs one of the last two tricks and lets the one it can have go", lead: 1, bids: "1600", hand: "01 16 25 36 04 33 03", plays: `${LEFT_WINS_FIVE}  233 22 02 03`, better: ["33"], kind: "neededTrickMissed" },
  { why: "the last tile, the last trick needed, the wrong number", lead: 0, bids: "7000", hand: "00 11 55 66 44 33 06", plays: `${SIX_TAKEN}  33 23 03 05  066`, better: ["060"], kind: "otherNumber" },
  { why: "the last tile, one trick too many by the wrong number", lead: 0, bids: "6001", hand: "00 11 55 66 44 33 06", plays: `${SIX_TAKEN}  33 23 03 05  060`, better: ["066"], kind: "otherNumber" },
  { why: "the last tile, 2-6 called by the number 2-2 is out in", lead: 0, bids: "7000", hand: "00 11 55 66 44 33 26", plays: `${SIX_TAKEN}  33 23 03 05  262`, better: ["266"], kind: "otherNumber" },
  { why: "needs two tricks and spends 0-0 where 1-2 was enough", lead: 1, bids: "2221", hand: "00 12 23 24 34 02 03", plays: "355 45 05 00", better: ["12"], kind: "trumpWasted" },
  { why: "needs every trick and leads 1-2 with 1-3 still out", lead: 0, bids: "7000", hand: "00 11 16 15 14 12 66", plays: "12", better: ["00", "11", "16", "15", "14"], kind: "easyToBeat" }
];

/** With a bid of 0 a trick is worth 5 to the player and is missed by somebody else, though the bid is no longer made. */
export const TRICKS_WITH_BID_0: readonly Position[] = [
  { why: "last to play, takes a trick 2-5 would have lost", lead: 1, bids: "0223", hand: "55 25 23 24 34 02 03", plays: "355 45 05 55" },
  { why: "the same in the second trick", lead: 1, bids: "0223", hand: "36 44 04 02 03 23 25", plays: "566 26 46 36  454 34 24 44" },
  { why: "keeps 1-1 when 0-0 would have taken it away", lead: 1, bids: "0312", hand: "11 01 23 24 34 02 25", plays: "00 12 13 01" },
  { why: "takes a trick early on", lead: 1, bids: "0322", hand: "01 16 55 25 02 03 23", plays: `${TRUMPS_GONE}  565 45 35 55` },
  { why: "leads 5-5", lead: 0, bids: "0223", hand: "55 02 23 24 25 34 03", plays: "55" },
  { why: "takes one of the last two tricks", lead: 1, bids: "0700", hand: "01 16 25 36 04 33 03", plays: `${LEFT_WINS_FIVE}  233 22 02 33` }
];

/** The game up to that tile, which is the last of the decisions. With the player at another seat, everyone moves on with them. */
export function reviewOf({ lead, bids, hand, plays, revealed }: Position, { matchId = "made-by-hand", seat = 0 } = {}): MatchReview {
  const round = {
    lead: (lead + seat) % 4,
    bids: [0, 1, 2, 3].map((one) => bids[(one - seat + 4) % 4]).join(""),
    hand: hand.replaceAll(" ", ""),
    plays: plays.replace(/\s+/gu, " "),
    ...(revealed === undefined ? {} : { revealed })
  };
  return matchReviewSchema.parse(unpackReview({ matchId, seat, names: ["A", "B", "C", "D"], rounds: [round] }));
}

export const written = ({ tile, declaredNumber }: MatchReview["decisions"][number]["played"]): string => `${tile.side1}${tile.side2}${declaredNumber ?? ""}`;
