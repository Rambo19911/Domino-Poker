import { crystalBonus, loadoutPlace, ownedWithGrants, type CrystalBonus, type LoadoutChoice, type SeasonId, type StoreItem, type StoreItemKind } from "@domino-poker/shared";

/** What the store shows of an item to one player, and so what they can do with it. */
export type ItemState =
  | { readonly kind: "loading" }
  /** `askFirst`: dear enough to ask once more before the coins go. */
  | { readonly kind: "forSale"; readonly askFirst: boolean }
  | { readonly kind: "short"; readonly missing: number }
  /** `requires`: id of the item to buy first. */
  | { readonly kind: "locked"; readonly requires: string; readonly level?: undefined }
  /** `level`: that of the crystal of the player's team, which opens it. */
  | { readonly kind: "locked"; readonly level: number; readonly requires?: undefined }
  | { readonly kind: "offSeason"; readonly season: SeasonId }
  | { readonly kind: "guest" }
  /** Shown before it can be bought. */
  | { readonly kind: "soon" }
  /** Owned, and not a thing to wear. */
  | { readonly kind: "owned" }
  | { readonly kind: "ownedToWear" }
  | { readonly kind: "worn" };

export interface Shopper {
  readonly signedIn: boolean;
  /** Null for a guest, and until known. */
  readonly balance: number | null;
  /** As the server lists it: what came with an item is not in it. */
  readonly owned: readonly string[] | null;
  readonly loadout: LoadoutChoice | null;
  /** The season whose goods are on sale; undefined until known, and where the server names none. */
  readonly season: SeasonId | undefined;
}

export const ASK_FIRST_FROM = 100_000;

/** The levels of the Sage are one path and are shown whole, also those that are not ready. */
export function comingSoon(item: StoreItem): boolean {
  return item.kind === "bot_assistant" && item.hidden === true;
}

export function itemState(item: StoreItem, shopper: Shopper): ItemState {
  if (comingSoon(item)) return { kind: "soon" };
  const bonus = crystalBonus(item.id);
  return bonus === undefined ? soldState(item, shopper) : bonusState(bonus, shopper);
}

/** Nobody can buy it, so there is no price to wait for: until it is known that the player has it, it is locked. */
function bonusState(bonus: CrystalBonus, { owned, loadout }: Shopper): ItemState {
  return loadout !== null && owned?.includes(bonus.id) === true ? ownedState(bonus, loadout) : { kind: "locked", level: bonus.level };
}

/** The server's own order of refusals, so that the store promises nothing the server then refuses. */
function soldState(item: StoreItem, { signedIn, balance, owned: bought, loadout, season }: Shopper): ItemState {
  if (bought === null || loadout === null) return { kind: "loading" };
  const owned = ownedWithGrants(bought);
  if (owned.includes(item.id)) return ownedState(item, loadout);
  if (item.season !== undefined && item.season !== season) return { kind: "offSeason", season: item.season };
  if (!signedIn) return { kind: "guest" };
  if (item.requires !== undefined && !owned.includes(item.requires)) return { kind: "locked", requires: item.requires };
  return priceState(item.price, balance);
}

function priceState(price: number, balance: number | null): ItemState {
  if (balance === null) return { kind: "loading" };
  return balance < price ? { kind: "short", missing: price - balance } : { kind: "forSale", askFirst: price >= ASK_FIRST_FROM };
}

function ownedState(item: StoreItem, loadout: LoadoutChoice): ItemState {
  const place = loadoutPlace(item.kind);
  if (place === undefined) return { kind: "owned" };
  return { kind: loadout[place] === item.id ? "worn" : "ownedToWear" };
}

/** The state of the standard look, which everyone has, in the place of this kind; undefined for a kind that is not worn. */
export function standardState(kind: StoreItemKind, loadout: LoadoutChoice | null): ItemState | undefined {
  const place = loadoutPlace(kind);
  if (place === undefined) return undefined;
  if (loadout === null) return { kind: "loading" };
  return { kind: loadout[place] === undefined ? "worn" : "ownedToWear" };
}
