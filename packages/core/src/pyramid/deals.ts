import { getFullSet } from "../dominoTile";
import { createDealRng } from "../multiplayer/determinism";
import { solve } from "./solve";
import type { Deal, Pockets } from "./types";

/** How many pockets each level of free practice has. */
export const LEVELS = { easy: 3, normal: 2, hard: 1 } as const satisfies Record<string, Pockets>;

export type Level = keyof typeof LEVELS;

export interface MadeDeal {
  readonly deal: Deal;
  readonly par: number;
}

/**
 * A plain Fisher-Yates shuffle, not the one the other games use: that one leaves runs
 * such as 2-2 2-3 2-4 together, and here all 28 tiles lie open.
 */
export function dealFrom(seed: string): Deal {
  const rng = createDealRng(seed);
  const deal = getFullSet();
  for (let last = deal.length - 1; last > 0; last -= 1) {
    const drawn = Math.floor(rng() * (last + 1));
    [deal[last], deal[drawn]] = [deal[drawn]!, deal[last]!];
  }
  return deal;
}

/**
 * The first deal of `seed:0`, `seed:1`, ... that can be cleared, with a par from `parFrom` to `parTo`.
 * It looks until it finds one: a range without any deal, such as only 1, never ends.
 */
export function makeDeal(seed: string, pockets: Pockets, parFrom = 0, parTo = Infinity): MadeDeal {
  for (let attempt = 0; ; attempt += 1) {
    const deal = dealFrom(`${seed}:${attempt}`);
    const par = solve(deal, pockets)?.par;
    if (par !== undefined && par >= parFrom && par <= parTo) {
      return { deal, par };
    }
  }
}

/** The deal of a day: two pockets, and neither too easy nor too long. */
export function dayDeal(seed: string): MadeDeal {
  return makeDeal(seed, 2, 3, 6);
}
