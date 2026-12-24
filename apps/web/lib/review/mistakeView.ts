import { isAce, isTrump, tileEquals, tileLabel, type DominoTile } from "@domino-poker/core";
import type { MatchReview, ReviewDecision } from "@domino-poker/shared";

import type { Locale } from "../i18n";
import type { ShopTexts } from "../store/texts";
import { intlLocale } from "../text/translate";
import type { ReviewMove } from "./gameAnalysis";
import type { ReviewedMove } from "./reviewedMove";

/** The table at the moment of one mistake, as the player saw it. */
export interface MistakeView {
  readonly round: number;
  readonly trick: number;
  /** What the trick asked for; `null`: the player was the one to lead it. */
  readonly asked: "trump" | number | null;
  /** The tiles of the trick, in the order they came. */
  readonly trickTiles: readonly ReviewDecision["table"][number][];
  readonly own: BidView;
  /** From the player's left on. */
  readonly others: readonly SeatView[];
  readonly hand: readonly HandTile[];
}

/** How many tricks somebody bid, and how many of them they had. */
export interface BidView {
  readonly bid: number;
  readonly taken: number;
}

export interface SeatView extends BidView {
  readonly seat: number;
  /** Tiles of theirs that lay face up. */
  readonly revealed: readonly DominoTile[];
}

export interface HandTile {
  readonly tile: DominoTile;
  readonly mayPlay: boolean;
  readonly isPlayed: boolean;
  readonly isBest: boolean;
}

export function mistakeView({ decisions, seat }: MatchReview, { index, played, best }: ReviewedMove): MistakeView {
  const { round, trick, table, bids, tricksWon, revealed, hand, legal } = decisions[index]!;
  const trickTiles = table.slice(table.length - (table.length % 4));
  return {
    round,
    trick,
    asked: askedBy(trickTiles[0]),
    trickTiles,
    own: { bid: bids[seat]!, taken: tricksWon[seat]! },
    others: [1, 2, 3].map((after) => {
      const one = (seat + after) % 4;
      return { seat: one, bid: bids[one]!, taken: tricksWon[one]!, revealed: revealed.filter((tile) => tile.seat === one).map(({ tile }) => tile) };
    }),
    hand: hand.map((tile) => ({
      tile,
      mayPlay: legal.some((move) => tileEquals(move.tile, tile)),
      isPlayed: tileEquals(played.tile, tile),
      isBest: tileEquals(best.tile, tile)
    }))
  };
}

function askedBy(lead: ReviewMove | undefined): MistakeView["asked"] {
  if (lead === undefined) return null;
  if (isTrump(lead.tile)) return "trump";
  return lead.declaredNumber ?? lead.tile.side1;
}

/** The number a tile was called by, where the tile alone does not say it. */
export function calledNumber({ tile, declaredNumber }: ReviewMove): number | null {
  return declaredNumber === undefined || isTrump(tile) || (isAce(tile) && tile.side1 === tile.side2) ? null : declaredNumber;
}

/** Why the better move is better, in one or two sentences. */
export function whyBetter({ played, best, mistake }: ReviewedMove, { bid, taken }: BidView, text: ShopTexts): string {
  // The same tile called by another number: only the number tells the two apart.
  const sameTile = tileEquals(played.tile, best.tile);
  const name = ({ tile, declaredNumber }: ReviewMove): string => {
    // A hyphen at which no line is broken.
    const label = tileLabel(tile).replace("-", "\u2011");
    return sameTile && declaredNumber !== undefined ? `${label}\u00a0(${declaredNumber})` : label;
  };
  const often = text("reviewPlain", { best: name(best), bid });
  if (mistake === "trump") return `${text("reviewTrump", { played: name(played) })} ${often}`;
  if (mistake === "lead") return `${text("reviewLead", { played: name(played), best: name(best) })} ${often}`;
  return bid > taken ? often : `${text("reviewFull")} ${often}`;
}

/** A chance in whole percent. The analysis plays a hand on many times and not in every way there is, so nothing is ever 0 or 100. */
export function chance(value: number, locale: Locale): string {
  const percent = new Intl.NumberFormat(intlLocale(locale), { style: "percent" });
  if (value < 0.01) return `<${percent.format(0.01)}`;
  return value > 0.99 ? `>${percent.format(0.99)}` : percent.format(value);
}
