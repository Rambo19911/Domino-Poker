import { CREST_SIZES, SMALL_CREST_PX, smallCrest } from "@domino-poker/shared";

import { httpBase } from "../auth/authApi";

/** The address of a crest's picture, for a crest shown `width` pixels of the page wide: sharp also where the screen has two points to each. */
export function crestAddress(code: string, width: number): string {
  const size = CREST_SIZES.find((each) => each >= 2 * width) ?? CREST_SIZES.at(-1);
  return `${httpBase()}/teams/crest/${width <= SMALL_CREST_PX ? smallCrest(code) : code}?s=${size}`;
}
