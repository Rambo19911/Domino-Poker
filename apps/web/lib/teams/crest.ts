import { CREST_SIZES, SMALL_CREST_PX, smallCrest } from "@domino-poker/shared";

import { httpBase } from "../auth/authApi";

/** As wide as the crest is on the rim of the player's picture in the lobby (LobbyCrest.tsx), in the head of the screen of Teams, and in its hall. */
export const RIM_CREST_WIDTH = 96;
export const HEAD_CREST_WIDTH = 58;
export const HALL_CREST_WIDTH = 512;

/** The address of a crest's picture, for a crest shown `width` pixels of the page wide: sharp also where the screen has two points to each. */
export function crestAddress(code: string, width: number): string {
  const size = CREST_SIZES.find((each) => each >= 2 * width) ?? CREST_SIZES.at(-1);
  return `${httpBase()}/teams/crest/${width <= SMALL_CREST_PX ? smallCrest(code) : code}?s=${size}`;
}
