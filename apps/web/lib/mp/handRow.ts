import type { VisualSeat } from "./gameTableView";

/** Where the tiles of a hand lie on the computer's table: the first beside its player's avatar, and how far the next one is. */
export interface HandRow {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly down: number;
}

export const HAND_ROWS: Readonly<Record<VisualSeat, HandRow>> = {
  0: { left: 493, top: 824, right: 90, down: 0 },
  1: { left: 80, top: 359, right: 0, down: 88 },
  2: { left: 778, top: 119, right: -89, down: 0 },
  3: { left: 1120, top: 648, right: 0, down: -88 }
};

/** The place of one of its tiles, counted from the avatar. */
export const placeInRow = ({ left, top, right, down }: HandRow, nth: number): { readonly left: number; readonly top: number } => ({ left: left + nth * right, top: top + nth * down });
