"use client";

import { useEffect, useMemo, useState, useSyncExternalStore } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";
import { readLocalStorage, writeLocalStorage } from "../safeStorage";
import { itemOfTheme, keptTheme } from "../theme";
import { createPlayerStore, type PlayerStore, type PlayerStoreState } from "./playerStore";
import { SHOP_ITEMS } from "./shopTabs";

export type UsePlayerStore = PlayerStoreState & Pick<PlayerStore, "load" | "buy" | "buySet" | "wear" | "wearAll">;

const browserTheme = (): string | undefined => itemOfTheme(keptTheme())?.id;

/**
 * The store of the account that is signed in, and a new one for the next account.
 * Nothing is asked of the server until `load`.
 */
export function usePlayerStore({ status, user, getToken, applyBalance }: Pick<UseAuthUser, "status" | "user" | "getToken" | "applyBalance">): UsePlayerStore {
  const signedIn = status === "authenticated";
  const userId = user?.id;
  const store = useMemo(
    () => createPlayerStore({ getToken: signedIn ? getToken : () => undefined, onBalance: applyBalance, browserTheme }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- another account is another store
    [signedIn, userId, getToken, applyBalance]
  );
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);
  return useMemo(() => ({ ...state, load: store.load, buy: store.buy, buySet: store.buySet, wear: store.wear, wearAll: store.wearAll }), [state, store]);
}

const SEEN_KEY = "domino-poker-store-seen";
const CHEAPEST = Math.min(...SHOP_ITEMS.map((item) => item.price));

/**
 * The dot on the store's button: the account owns nothing yet and has the coins
 * for something. It is gone for good once the store has been opened.
 */
export function useStoreDot({ owned, load }: UsePlayerStore, balance: number | null): { readonly shown: boolean; readonly seen: () => void } {
  // Seen until this browser says otherwise: the server that draws the page first cannot know.
  const [seen, setSeen] = useState(true);
  useEffect(() => setSeen(readLocalStorage(SEEN_KEY) !== null), []);
  const possible = !seen && balance !== null && balance >= CHEAPEST;
  useEffect(() => {
    if (possible) void load();
  }, [possible, load]);
  return {
    shown: possible && owned?.length === 0,
    seen: () => {
      setSeen(true);
      writeLocalStorage(SEEN_KEY, "1");
    }
  };
}
