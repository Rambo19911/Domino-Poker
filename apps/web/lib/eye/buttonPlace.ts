import type { VisualSeat } from "../mp/gameTableView";
import type { Pt } from "../mp/mobileLayout";
import { REVEALED_POS } from "../mp/mobileLayout";
import { HAND_ROWS, placeInRow } from "../mp/handRow";
import type { EyeHand } from "./hands";
import { sizeOf } from "./place";
import type { Point } from "./pieces";

/** Where the button of Crystal Eye stands: its middle, in the table's own pixels. */
export interface EyePlace {
  readonly at: Point;
  /** The stage is a phone's: an avatar is pressed first, and then a back in a row over the table. */
  readonly isPhone: boolean;
  /**
   * The small table of the store. `moved`: how far its hands lie from where they lie at a table. A press beside it is meant
   * for something else in the window, and goes there.
   */
  readonly sample?: { readonly moved: Readonly<Record<VisualSeat, Point>> };
}

/** Between the avatar and the player's own hand: under the numbers, the Dealer sign and the clock of their turn. */
export const DESKTOP_EYE: EyePlace = { at: [441, 968], isPhone: false };

/** Across from the hint. At a room's table the player's own reaction comes up there, and at the cup's the chat has its button: there it stands higher, and on the other side. */
export const PHONE_EYE = {
  bots: { at: [124, 2110], isPhone: true },
  room: { at: [104, 2020], isPhone: true },
  cup: { at: [996, 1996], isPhone: true }
} as const satisfies Readonly<Record<string, EyePlace>>;

/** Where a back lies that may be pressed: the corner of its box, in the table's pixels, and how large it is drawn. */
export interface BackPlace {
  readonly left: number;
  readonly top: number;
  readonly isLying: boolean;
  readonly scale: number;
}

const PHONE_ROW = { middle: 540, top: 710, step: 150, scale: 1.6 } as const;

/** The backs of a hand from its avatar outwards; on a phone, which draws none, in a row over the table. */
export function backPlaces({ side, backs, from }: EyeHand, { isPhone, sample }: EyePlace): readonly BackPlace[] {
  const { middle, top, step, scale } = PHONE_ROW;
  const [right, down] = sample?.moved[side] ?? [0, 0];
  const row = HAND_ROWS[side];
  const laid = { ...row, left: row.left + right, top: row.top + down };
  const isLying = !isPhone && HAND_ROWS[side].down !== 0;
  return Array.from({ length: backs }, (_, nth) =>
    isPhone
      ? { left: middle - sizeOf(false)[0] / 2 + (nth - (backs - 1) / 2) * step, top, isLying, scale }
      : { ...placeInRow(laid, from + nth), isLying, scale: 1 }
  );
}

export function middleOf({ left, top, isLying }: BackPlace): Point {
  const [wide, high] = sizeOf(isLying);
  return [left + wide / 2, top + high / 2];
}

/** The eye of light opens so far over the middle of a tile. */
const OVER = 60;

/** Where the light goes: on a phone the tile that opens is laid down beside its player's avatar. */
export function lightTo(hand: EyeHand, back: BackPlace, isPhone: boolean): Point {
  const laid = (pt: Pt): Point => [pt.cx * 1080, pt.cy * 2340];
  const [x, y] = isPhone ? laid(REVEALED_POS[hand.side][hand.from]!) : middleOf(back);
  return [x, y - OVER];
}
