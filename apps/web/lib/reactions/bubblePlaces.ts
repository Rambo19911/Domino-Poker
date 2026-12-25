import type { TablePlaces } from "../classic/tableLayout";

/** Where a player sits as the table is drawn: 0 at the bottom, and on round to the left. */
export type TableSide = 0 | 1 | 2 | 3;

/** Where the bubble of each seat stands, in the table's own pixels: a square, by its top left corner. */
export interface BubblePlaces {
  readonly size: number;
  readonly at: Readonly<Record<TableSide, { readonly x: number; readonly y: number }>>;
}

// Each stands at its player's avatar, on the side of the table where there is one free, and on
// nothing of the game: no tile, number, clock or name (tests/e2e/reactions.spec.ts measures it).

/** The Domino Poker stage of a computer, 1920×1080. */
export const DESKTOP_BUBBLES: BubblePlaces = {
  size: 110,
  at: { 0: { x: 250, y: 710 }, 1: { x: 240, y: 270 }, 2: { x: 982, y: 275 }, 3: { x: 1000, y: 700 } }
};

/** The Domino Poker stage of a phone, 1080×2340. The player's own is beside the button that sent it, or beside the avatar where the button is on the other side. */
const phoneBubbles = (own: number): BubblePlaces => ({
  size: 190,
  at: { 0: { x: own, y: 2112 }, 1: { x: 175, y: 745 }, 2: { x: 443, y: 658 }, 3: { x: 715, y: 745 } }
});
export const PHONE_BUBBLES: Readonly<Record<"left" | "right", BubblePlaces>> = { left: phoneBubbles(64), right: phoneBubbles(221) };

/** The Classic stage of a computer: its line may lie over the whole middle, so they stand on the outer side. */
export const CLASSIC_BUBBLES: BubblePlaces = {
  size: 110,
  at: { 0: { x: 272, y: 969 }, 1: { x: 228, y: 4 }, 2: { x: 982, y: 4 }, 3: { x: 1138, y: 969 } }
};

/**
 * The Classic table of a phone. The score is over the others' avatars, and their tiles and the
 * line are under them: theirs stand on the avatar itself, above the name. Where a clock or a
 * title lifts the name they are smaller (`styles/reactions.css`).
 */
export function classicPhoneBubbles({ seats, me, k }: TablePlaces): BubblePlaces {
  const over = (side: 1 | 2 | 3) => ({ x: seats[side].profile.x + 4 * k, y: seats[side].profile.y - 20 * k });
  // The player's own is beside the button that sent it.
  return { size: 64 * k, at: { 0: { x: me.x - 126 * k, y: me.y + 60 * k }, 1: over(1), 2: over(2), 3: over(3) } };
}

/** The same table for All Fives, where the sum of the open ends stands beside the button: the player's own is on the other side of the avatar, under the tiles that lie open there at a round's end. */
export function fivesPhoneBubbles(places: TablePlaces): BubblePlaces {
  const { size, at } = classicPhoneBubbles(places);
  const { me, k } = places;
  return { size, at: { ...at, 0: { x: me.x + me.w + 6 * k, y: at[0].y } } };
}
