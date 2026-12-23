import type { TablePlaces } from "../classic/tableLayout";
import { MP_MOBILE_POS, MP_MOBILE_SIZE } from "../mp/mobileLayout";
import type { BubblePlaces, TableSide } from "./bubblePlaces";

// A gift stands on the top edge of its player's avatar, in the middle: between the marks that
// may be on the edge there, and on nothing of the game (tests/e2e/gifts.spec.ts measures it).

/** The avatars of a computer's stage are 144 wide. */
const onDesktop = (left: number, top: number) => ({ x: left + 50, y: top - 14 });

/** The Domino Poker stage of a computer; the Classic one has the same seats. */
export const DESKTOP_GIFTS: BubblePlaces = {
  size: 44,
  at: { 0: onDesktop(240, 825), 1: onDesktop(80, 112), 2: onDesktop(965, 119), 3: onDesktop(1121, 824) }
};

const PHONE_SIZE = 88;
/** Inside the edge: at the sides of the table two round numbers stand close over the avatar. */
const onPhone = (side: TableSide) => {
  const { cx, cy } = MP_MOBILE_POS.seats[side].profile;
  return { x: cx * 1080 - PHONE_SIZE / 2, y: cy * 2340 - MP_MOBILE_SIZE.profilePx / 2 };
};

/** The Domino Poker stage of a phone, 1080×2340. */
export const PHONE_GIFTS: BubblePlaces = { size: PHONE_SIZE, at: { 0: onPhone(0), 1: onPhone(1), 2: onPhone(2), 3: onPhone(3) } };

/** The Classic table of a phone: the score is close over the others' avatars, and the hand over the player's. */
export function classicPhoneGifts({ seats, me, k }: TablePlaces): BubblePlaces {
  const size = 26 * k;
  const over = ({ x, y, w }: { readonly x: number; readonly y: number; readonly w: number }) => ({ x: x + (w - size) / 2, y: y - 7 * k });
  return { size, at: { 0: over(me), 1: over(seats[1].profile), 2: over(seats[2].profile), 3: over(seats[3].profile) } };
}
