/**
 * The collection of a season: which goods it is, what a player still misses of it, and what
 * that costs. The only place that knows it, for the page that shows a price and for the server
 * that takes it.
 */
import { STORE_CATALOG, type SeasonId, type StoreItem } from "./store-catalog.js";

/** By name, not derived from `item.season`: a fifth item added one day would take the look from those who have it. */
export const SEASON_SETS: Readonly<Record<SeasonId, readonly string[]>> = {
  winter: ["back.sapphire-frost", "frame.sapphire-frost", "emblem.snowflake", "banner.crystal-palace"],
  spring: ["back.emerald-scales", "frame.botanical", "emblem.spring", "banner.sanctuary"],
  summer: ["back.golden-sunburst", "frame.solar-eclipse", "emblem.summer", "banner.eclipse"],
  autumn: ["back.amber-oak", "frame.amber-oak", "emblem.amber-oak", "banner.amber-oak"]
};

/** What is off for who has none of the goods and buys them all at once. */
export const WHOLE_SET_OFF_PERCENT = 10;

export interface SeasonSet {
  readonly have: number;
  readonly need: number;
  /** What is missing, each with what is paid for it when all that is missing is bought at once. */
  readonly missing: readonly { readonly item: StoreItem; readonly price: number }[];
  /** What the missing goods cost one by one, and what they cost at once. The same unless `have` is 0. */
  readonly oneByOne: number;
  readonly price: number;
}

const sumOf = (prices: readonly number[]): number => prices.reduce((sum, price) => sum + price, 0);

export function seasonSet(season: SeasonId, owned: readonly string[]): SeasonSet {
  const goods = STORE_CATALOG.filter(({ id }) => SEASON_SETS[season].includes(id));
  const lacking = goods.filter(({ id }) => !owned.includes(id));
  const have = goods.length - lacking.length;
  // Taken from each good, not from the sum: the server writes down one payment for each.
  const percent = have === 0 ? 100 - WHOLE_SET_OFF_PERCENT : 100;
  const missing = lacking.map((item) => ({ item, price: (item.price * percent) / 100 }));
  return {
    have,
    need: goods.length,
    missing,
    oneByOne: sumOf(lacking.map(({ price }) => price)),
    price: sumOf(missing.map(({ price }) => price))
  };
}
