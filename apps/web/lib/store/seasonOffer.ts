import { loadoutPlace, ownedWithRewards, SEASON_SETS, seasonSet, STORE_CATALOG, type LoadoutChoice, type SeasonId, type SeasonSet, type StoreItem } from "@domino-poker/shared";

import { itemOfTheme } from "../theme";
import { itemState, type ItemState, type Shopper } from "./itemState";

/** A season's whole collection as the store offers it to one player. */
export interface SeasonOffer {
  /** The look that the collection earns, at the price of all that is still missing. */
  readonly item: StoreItem;
  readonly state: ItemState;
  readonly set: SeasonSet;
  /** The look and the four goods, each in its place. Null while something is missing, once all five are worn, and until it is known what is worn. */
  readonly wearAll: LoadoutChoice | null;
}

/**
 * The collection as one thing to buy; undefined while the season's look is not ready. The price is
 * the one on the button and the one that the purchase sends.
 */
export function collectionItem(season: SeasonId, owned: readonly string[], ready: readonly SeasonId[]): StoreItem | undefined {
  const look = ready.includes(season) ? itemOfTheme(season) : undefined;
  return look && { id: look.id, kind: look.kind, name: look.name, season, price: seasonSet(season, owned).price };
}

/**
 * Null: there is nothing to offer. The season's look is not ready, or it is not known what is
 * owned, and so what the rest costs. `ready`: the seasons whose look is ready.
 */
export function seasonOffer(season: SeasonId, shopper: Shopper, ready: readonly SeasonId[]): SeasonOffer | null {
  if (shopper.owned === null) return null;
  // Who owns the goods has the look, also by a list that does not name it: it is never for sale at 0.
  const owned = ownedWithRewards(shopper.owned, undefined, ready);
  const item = collectionItem(season, owned, ready);
  if (item === undefined) return null;
  const set = seasonSet(season, owned);
  const whole = [item, ...STORE_CATALOG.filter(({ id }) => SEASON_SETS[season].includes(id))];
  const toPutOn = set.missing.length === 0 && shopper.loadout !== null && !allWorn(whole, shopper.loadout);
  return { item, state: itemState(item, { ...shopper, owned }), set, wearAll: toPutOn ? inPlaces(whole) : null };
}

function allWorn(items: readonly StoreItem[], loadout: LoadoutChoice): boolean {
  const worn = Object.values(loadout);
  return items.every(({ id }) => worn.includes(id));
}

function inPlaces(items: readonly StoreItem[]): LoadoutChoice {
  return items.reduce<LoadoutChoice>((choice, { id, kind }) => {
    const place = loadoutPlace(kind);
    return place === undefined ? choice : { ...choice, [place]: id };
  }, {});
}
