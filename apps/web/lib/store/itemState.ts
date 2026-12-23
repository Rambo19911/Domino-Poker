import { loadoutPlace, ownedWithGrants, type LoadoutChoice, type SeasonId, type StoreItem, type StoreItemKind } from "@domino-poker/shared";

/** What the store shows of an item to one player, and so what they can do with it. */
export type ItemState =
  | { readonly kind: "loading" }
  /** `askFirst`: dear enough to ask once more before the coins go. */
  | { readonly kind: "forSale"; readonly askFirst: boolean }
  | { readonly kind: "short"; readonly missing: number }
  /** `requires`: id of the item to buy first. */
  | { readonly kind: "locked"; readonly requires: string }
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

/** The server's own order of refusals, so that the store promises nothing the server then refuses. */
export function itemState(item: StoreItem, { signedIn, balance, owned: bought, loadout, season }: Shopper): ItemState {
  if (comingSoon(item)) return { kind: "soon" };
  if (bought === null || loadout === null) return { kind: "loading" };
  const owned = ownedWithGrants(bought);
  if (owned.includes(item.id)) return ownedState(item, loadout);
  if (item.season !== undefined && item.season !== season) return { kind: "offSeason", season: item.season };
  if (!signedIn) return { kind: "guest" };
  if (item.requires !== undefined && !owned.includes(item.requires)) return { kind: "locked", requires: item.requires };
  if (balance === null) return { kind: "loading" };
  return balance < item.price
    ? { kind: "short", missing: item.price - balance }
    : { kind: "forSale", askFirst: item.price >= ASK_FIRST_FROM };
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
