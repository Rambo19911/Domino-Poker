import type { TablePlaces } from "../classic/tableLayout";

/** Where the reactions' button stands, in the table's own pixels: a square, by its top left corner. */
export interface ButtonPlace {
  readonly x: number;
  readonly y: number;
  readonly size: number;
}

// At every table it stands by the player's own seat at the bottom, close to the avatar, and on
// nothing of the game: no tile, number, clock, sign or name (tests/e2e/reactions.spec.ts measures it).

/** A computer's stage, Domino Poker's and Classic's: their seats are the same. */
export const DESKTOP_BUTTON: ButtonPlace = { x: 206, y: 972, size: 60 };

/** The Domino Poker stage of a phone: left of the avatar, under the bid. At a cup's table the chat's button is on that side, and this one is on the other. */
export const PHONE_BUTTON: Readonly<Record<"left" | "right", ButtonPlace>> = {
  left: { x: 272, y: 2096, size: 120 },
  right: { x: 800, y: 2060, size: 120 }
};

/** The Classic table of a phone: left of the avatar, under "Your turn". */
export function classicPhoneButton({ me, k }: TablePlaces): ButtonPlace {
  return { x: me.x - 56 * k, y: me.y + 64 * k, size: 44 * k };
}

/** The lowest edge of what opens from the button on a computer's stage: over the avatar and "Your turn", so that the hand stays free. */
const OPENS_ABOVE = 766;

/** The same edge and the stage's left one in the window's pixels, from where the button is there. */
export function opensAt(button: { readonly left: number; readonly top: number; readonly width: number }): { readonly left: number; readonly bottom: number } {
  const scale = button.width / DESKTOP_BUTTON.size;
  return { left: button.left - DESKTOP_BUTTON.x * scale, bottom: button.top - (DESKTOP_BUTTON.y - OPENS_ABOVE) * scale };
}
