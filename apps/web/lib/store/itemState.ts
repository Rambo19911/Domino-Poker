import { loadoutPlace, type LoadoutChoice, type SeasonId, type StoreItem, type StoreItemKind } from "@domino-poker/shared";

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
  /** Owned, and not a thing to wear. */
  | { readonly kind: "owned" }
  | { readonly kind: "ownedToWear" }
  | { readonly kind: "worn" };

export interface Shopper {
  readonly signedIn: boolean;
  /** Null for a guest, and until known. */
  readonly balance: number | null;
  readonly owned: readonly string[] | null;
  readonly loadout: LoadoutChoice | null;
}

const ASK_FIRST_FROM = 100_000;

/** The server's own order of refusals, so that the store promises nothing the server then refuses. */
export function itemState(item: StoreItem, { signedIn, balance, owned, loadout }: Shopper): ItemState {
  if (owned === null || loadout === null) return { kind: "loading" };
  if (owned.includes(item.id)) return ownedState(item, loadout);
  // The server has no season open yet and does not say so: nothing seasonal can be bought.
  if (item.season !== undefined) return { kind: "offSeason", season: item.season };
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
