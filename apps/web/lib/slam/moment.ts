import { isAce, isTrump, tileEquals, trumpPriority, type DominoTile } from "@domino-poker/core";

/**
 * How hard a tile comes down. The game's moment decides it, never what the effect
 * cost. Each game has its own rule for it; the effects know only this.
 */
export interface SlamMoment {
  /** 1 is a slam in full. */
  readonly power: number;
  readonly shake: ScreenShake;
  readonly reach: SlamReach;
}

export type ScreenShake = "none" | "light" | "full" | "strong";

/**
 * Which tiles the slam moves. Domino Poker: those of the trick, those of the player's
 * own hand too, or all of the table's. Classic Domino: those beside it in the line, or
 * the whole line, in a wave from the end where the tile was put.
 */
export type SlamReach = "trick" | "trickAndHand" | "table" | "beside" | "line";

/**
 * A Domino Poker table as a tile comes down on it. Only what everyone at the table
 * sees: a slam must never tell what a player cannot know yet.
 */
export interface PokerTable {
  /** The tiles this one joins, in the order they came. */
  readonly trick: readonly DominoTile[];
  /** Each seat's bid and the tricks it has, the one this tile makes whole among them. */
  readonly seats: readonly { readonly bid: number; readonly taken: number }[];
  /** The seat that takes the trick this tile makes whole; null while it is not whole. */
  readonly taker: number | null;
}

const TRICKS_IN_ROUND = 7;

/** A trump that beats none; a tile charged with Lightning comes down no softer. */
export const TRUMP_SLAM: SlamMoment = { power: 0.75, shake: "light", reach: "trickAndHand" };

/** Null: a plain tile, which has no slam. */
export function slamMoment(tile: DominoTile, table: PokerTable): SlamMoment | null {
  if (decidesBid(table)) return { power: 1.25, shake: "strong", reach: "table" };
  if (isTrump(tile)) return isTopTrump(tile, table.trick) ? { power: 1, shake: "full", reach: "table" } : TRUMP_SLAM;
  return isAce(tile) ? { power: 0.4, shake: "none", reach: "trick" } : null;
}

/** The trick's taker makes the bid exactly, with no trick left to pass it, or has just passed it. */
function decidesBid({ seats, taker }: PokerTable): boolean {
  const seat = taker === null ? undefined : seats[taker];
  if (seat === undefined) return false;
  const taken = seats.reduce((sum, each) => sum + each.taken, 0);
  return seat.taken === seat.bid + 1 || (seat.taken === seat.bid && taken === TRICKS_IN_ROUND);
}

/** 0-0 and 1-1 always; another trump when it beats one, and so every one, already in the trick. */
function isTopTrump(tile: DominoTile, trick: readonly DominoTile[]): boolean {
  if (tileEquals(tile, { side1: 0, side2: 0 }) || tileEquals(tile, { side1: 1, side2: 1 })) return true;
  const trumps = trick.filter(isTrump);
  return trumps.length > 0 && trumps.every((other) => trumpPriority(tile) < trumpPriority(other));
}

/** A Classic Domino table as a tile comes down on its line, as everyone at the table sees it then. */
export interface ClassicTable {
  readonly double: boolean;
  /** The table shows that the next player has nothing to play. */
  readonly passes: boolean;
  /** The tile was its player's last. */
  readonly wins: boolean;
}

/** A tile after which the next player must pass; one charged with Lightning comes down no softer. */
export const PASS_SLAM: SlamMoment = { power: 0.75, shake: "light", reach: "line" };

/** Null: a plain tile, which has no slam. */
export function classicSlam({ double, passes, wins }: ClassicTable): SlamMoment | null {
  if (wins) return { power: 1.25, shake: "strong", reach: "line" };
  if (passes) return PASS_SLAM;
  return double ? { power: 0.4, shake: "none", reach: "beside" } : null;
}
