import { getStoreItem, ownedWithRewards, publicLoadoutSchema, vaultString, type LoadoutChoice } from "@domino-poker/shared";

import { readErrorBalance } from "../slots/slotsApi";
import { deviceSeason, seasonOf, type SeasonNow } from "./season";
import { apiBuyItem, apiFetchLoadout, apiFetchOwned, apiSaveLoadout, type LoadoutView } from "./storeApi";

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
  /** Puts an item in its place; without one the place has the standard look. False: it was not saved. */
  readonly wear: (place: keyof LoadoutChoice, itemId: string | undefined) => Promise<boolean>;
}

export interface PlayerStoreState {
  readonly status: "loading" | "ready" | "failed";
  /** Ids of the items owned; null until known. */
  readonly owned: readonly string[] | null;
  /** Null until known. */
  readonly worn: LoadoutView | null;
  /** As the server says it, and by its clock; a guest, who asks it nothing, goes by the device's. */
  readonly season?: SeasonNow | undefined;
  /** The item being paid for. */
  readonly buying: string | null;
}

/**
 * `owned`: it was the player's already, and cost nothing. `offSeason`: its season has ended, and
 * `season` says so by now. `busy`: another purchase was still under way.
 */
export type BuyOutcome = "bought" | "owned" | "insufficient" | "offSeason" | "failed" | "busy";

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
    // The engravings are owned, not chosen.
    return { ...confirmed, loadout: wanted, public: { ...publicLoadoutSchema.parse(wanted), vault: confirmed.public.vault } };
  };

  const read = async (known: string): Promise<void> => {
    if (state.status === "failed") set({ status: "loading" });
    const before = changes;
    const [owned, worn] = await Promise.all([apiFetchOwned(known), apiFetchLoadout(known)]);
    if (before !== changes) return read(known);
    const nowOwned = owned.ok ? owned.data.owned : state.owned;
    const theme = browserTheme();
    const toMove = worn.ok && !worn.data.saved && theme !== undefined && nowOwned?.includes(theme) === true;
    if (worn.ok) confirmed = toMove ? { ...worn.data, loadout: { ...worn.data.loadout, theme } } : worn.data;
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
      if (result.ok) confirmed = result.data;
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

  return {
    get: () => state,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    load: () => (token === undefined ? Promise.resolve() : load(token)),
    buy: async (itemId) => {
      if (state.buying !== null) return "busy";
      if (token === undefined) return "failed";
      set({ buying: itemId });
      const result = await apiBuyItem(token, itemId);
      changes += 1;
      const offSeason = !result.ok && result.error === "off_season";
      // Until the server has said which season it is, the item must not look as if it could be bought.
      if (offSeason) await load(token);
      const balance = result.ok ? result.data.balance : readErrorBalance(result.body);
      const owned = result.ok ? ownedWithRewards([...(state.owned ?? []), itemId]) : state.owned;
      // An engraving is worn as soon as it is owned: the answer does not say so, but the server draws it from the same list.
      if (confirmed !== null && owned !== null && getStoreItem(itemId)?.kind === "vault_tier") confirmed = { ...confirmed, public: { ...confirmed.public, vault: vaultString(owned) } };
      set({ buying: null, owned, worn: shown() });
      if (balance !== undefined && getToken() === token) onBalance(balance);
      if (result.ok) return result.data.alreadyOwned ? "owned" : "bought";
      // Still in season by what is known: the question failed too.
      if (offSeason && getStoreItem(itemId)?.season !== state.season?.id) return "offSeason";
      return result.error === "insufficient_coins" ? "insufficient" : "failed";
    },
    wear: (place, itemId) => {
      const now = shown();
      if (token === undefined || now === null) return Promise.resolve(false);
      const { [place]: _before, ...others } = now.loadout;
      return choose(token, itemId === undefined ? others : { ...others, [place]: itemId });
    }
  };
}
