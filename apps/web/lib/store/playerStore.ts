import { getStoreItem, ownedWithRewards, publicLoadoutSchema, SEASON_SETS, vaultString, type LoadoutChoice, type SeasonId, type StoreItem } from "@domino-poker/shared";

import type { AuthResult } from "../auth/authApi";
import { readySeasons } from "../season/ready";
import { readErrorBalance } from "../slots/slotsApi";
import { deviceSeason, seasonOf, type SeasonNow } from "./season";
import { collectionItem } from "./seasonOffer";
import { apiBuyItem, apiBuySet, apiFetchLoadout, apiFetchOwned, apiSaveLoadout, type BuyResult, type LoadoutView } from "./storeApi";

/**
 * What one account has in the store, and the only way to change it: every screen
 * that sells, or lets the player choose what to wear, goes through this. The
 * server decides; what is here is its last answer, with the player's own choice
 * shown before it is saved.
 */
export interface PlayerStore {
  readonly get: () => PlayerStoreState;
  readonly subscribe: (listener: () => void) => () => void;
  /** Asks the server. What is known already stays in view meanwhile, and when the question fails. */
  readonly load: () => Promise<void>;
  readonly buy: (itemId: string) => Promise<BuyOutcome>;
  /** Buys all that is missing of a season's collection, for the price that `seasonOffer` shows. */
  readonly buySet: (season: SeasonId) => Promise<BuyOutcome>;
  /** Puts an item in its place; without one the place has the standard look. False: it was not saved. */
  readonly wear: (place: keyof LoadoutChoice, itemId: string | undefined) => Promise<boolean>;
  /** Puts several items on at once, each in its place, and leaves the other places as they are. False: none of it was saved. */
  readonly wearAll: (choice: LoadoutChoice) => Promise<boolean>;
}

export interface PlayerStoreState {
  readonly status: "loading" | "ready" | "failed";
  /** Ids of the items owned; null until known. */
  readonly owned: readonly string[] | null;
  /** Null until known. */
  readonly worn: LoadoutView | null;
  /** As the server says it, and by its clock; a guest, who asks it nothing, goes by the device's. */
  readonly season?: SeasonNow | undefined;
  /** The item being paid for; of a season's collection, its look. */
  readonly buying: string | null;
}

/**
 * `owned`: it was the player's already, and cost nothing. `offSeason`: its season has ended, and
 * `season` says so by now. `changed`: a collection costs something else by now, nothing was taken,
 * and `owned` is as the server has it, so the price is the new one. `busy`: another purchase was
 * still under way.
 */
export type BuyOutcome = "bought" | "owned" | "insufficient" | "offSeason" | "changed" | "failed" | "busy";

/** One thing to pay for. */
interface Order {
  /** The item that is shown as being paid for. */
  readonly id: string;
  /** What is owned once it is paid. */
  readonly goods: readonly string[];
  readonly season: SeasonId | undefined;
  readonly send: (token: string) => Promise<AuthResult<BuyResult>>;
}

/** The server's view, without what only a later release than this page can draw. */
const readable = (view: LoadoutView): LoadoutView => ({ ...view, public: publicLoadoutSchema.parse(view.public) });

/** What the page knows is out of date when the server refuses with one of these. */
const OUT_OF_DATE: readonly string[] = ["off_season", "changed"];

const NOTHING_KNOWN: PlayerStoreState = { status: "loading", owned: null, worn: null, buying: null };
const GUEST: PlayerStoreState = { status: "ready", owned: [], worn: { loadout: {}, public: {}, saved: false }, buying: null };

export function createPlayerStore({ getToken, onBalance, browserTheme }: {
  readonly getToken: () => string | undefined;
  readonly onBalance: (balance: number) => void;
  /** Id of the theme this browser keeps, from before accounts kept it. */
  readonly browserTheme: () => string | undefined;
}): PlayerStore {
  // One store belongs to one account: a choice still waiting must not be saved for the next one.
  const token = getToken();
  let state = token === undefined ? { ...GUEST, season: deviceSeason() } : NOTHING_KNOWN;
  const listeners = new Set<() => void>();
  const set = (change: Partial<PlayerStoreState>): void => {
    state = { ...state, ...change };
    for (const listener of listeners) listener();
  };

  /** Moves with everything the server was told here: an answer to an older question is then out of date. */
  let changes = 0;
  let loading: Promise<void> | null = null;
  /** The server's own view, and the choice that is not saved yet. */
  let confirmed: LoadoutView | null = null;
  let wanted: LoadoutChoice | null = null;
  let saving: Promise<boolean> | null = null;

  const shown = (): LoadoutView | null => {
    if (confirmed === null || wanted === null) return confirmed;
    // The engravings are owned, and the crest is the team's: neither is chosen.
    const { vault, crest } = confirmed.public;
    return { ...confirmed, loadout: wanted, public: { ...publicLoadoutSchema.parse(wanted), vault, ...(crest && { crest }) } };
  };

  const read = async (known: string): Promise<void> => {
    if (state.status === "failed") set({ status: "loading" });
    const before = changes;
    const [owned, worn] = await Promise.all([apiFetchOwned(known), apiFetchLoadout(known)]);
    if (before !== changes) return read(known);
    const nowOwned = owned.ok ? owned.data.owned : state.owned;
    const theme = browserTheme();
    const toMove = worn.ok && !worn.data.saved && theme !== undefined && nowOwned?.includes(theme) === true;
    if (worn.ok) confirmed = readable(toMove ? { ...worn.data, loadout: { ...worn.data.loadout, theme } } : worn.data);
    set({ owned: nowOwned, season: owned.ok ? seasonOf(owned.data) : state.season, worn: shown(), status: nowOwned !== null && confirmed !== null ? "ready" : "failed" });
    // The account has never chosen: what the browser kept is its first choice. Not saved, it is still worn here and asked for again with the next look.
    if (toMove && confirmed !== null && wanted === null) void choose(known, confirmed.loadout);
  };

  /** One request at a time, and of the choices made meanwhile only the last: the server ends with it. */
  const save = async (known: string): Promise<boolean> => {
    let saved = true;
    while (wanted !== null) {
      const choice: LoadoutChoice = wanted;
      changes += 1;
      const result = await apiSaveLoadout(known, choice);
      changes += 1;
      saved = result.ok;
      if (result.ok) confirmed = readable(result.data);
      if (wanted === choice) wanted = null;
    }
    set({ worn: shown() });
    return saved;
  };

  const choose = (known: string, choice: LoadoutChoice): Promise<boolean> => {
    wanted = choice;
    set({ worn: shown() });
    saving ??= save(known).finally(() => {
      saving = null;
    });
    return saving;
  };

  const load = (known: string): Promise<void> => {
    loading ??= read(known).finally(() => {
      loading = null;
    });
    return loading;
  };

  /** The collection at the price it has by what is known now. */
  const offered = (season: SeasonId): StoreItem | undefined => (state.owned === null ? undefined : collectionItem(season, state.owned, readySeasons()));

  const pay = async ({ id, goods, season, send }: Order): Promise<BuyOutcome> => {
    if (state.buying !== null) return "busy";
    if (token === undefined) return "failed";
    set({ buying: id });
    const result = await send(token);
    changes += 1;
    if (!result.ok) {
      // Until the server has said how things are now, it must not look as if it could be bought.
      if (OUT_OF_DATE.includes(result.error)) await load(token);
      set({ buying: null });
      tellBalance(readErrorBalance(result.body));
      return refusal(result.error, season);
    }
    const owned = ownedWithRewards([...(state.owned ?? []), ...goods], undefined, readySeasons());
    engrave(goods, owned);
    set({ buying: null, owned, worn: shown() });
    tellBalance(result.data.balance);
    return result.data.alreadyOwned ? "owned" : "bought";
  };

  /** An engraving is worn as soon as it is owned: the answer does not say so, but the server draws it from the same list. */
  const engrave = (goods: readonly string[], owned: readonly string[]): void => {
    if (confirmed === null || !goods.some((id) => getStoreItem(id)?.kind === "vault_tier")) return;
    confirmed = { ...confirmed, public: { ...confirmed.public, vault: vaultString(owned) } };
  };

  const tellBalance = (balance: number | undefined): void => {
    if (balance !== undefined && getToken() === token) onBalance(balance);
  };

  const refusal = (error: string, season: SeasonId | undefined): BuyOutcome => {
    if (error === "insufficient_coins") return "insufficient";
    if (error === "changed") return "changed";
    // Still in season by what is known: the question failed too.
    return error === "off_season" && season !== state.season?.id ? "offSeason" : "failed";
  };

  const wearAll = (choice: LoadoutChoice): Promise<boolean> => {
    const now = shown();
    if (token === undefined || now === null) return Promise.resolve(false);
    return choose(token, { ...now.loadout, ...choice });
  };

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load: () => (token === undefined ? Promise.resolve() : load(token)),
    buy: (itemId) => pay({ id: itemId, goods: [itemId], season: getStoreItem(itemId)?.season, send: (known) => apiBuyItem(known, itemId) }),
    buySet: async (season) => {
      const item = offered(season);
      if (item === undefined) return "failed";
      const { id, price } = item;
      const outcome = await pay({ id, goods: SEASON_SETS[season], season, send: (known) => apiBuySet(known, season, price) });
      // Still the old price by what is known: the question failed too.
      return outcome === "changed" && offered(season)?.price === price ? "failed" : outcome;
    },
    wear: (place, itemId) => wearAll({ [place]: itemId }),
    wearAll
  };
}
