"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";
import { createTicketStore, type TicketStore, type TicketStoreState } from "./ticketStore";

export type BossTickets = TicketStoreState & Pick<TicketStore, "load" | "buy" | "start" | "finish">;

/**
 * The boss tickets of the account that is signed in, and new ones for the next account. Lives
 * above the screens: a ticket is bought in the arena, played at the table, and its result may
 * go to the server from anywhere. The server is asked for them as the arena opens.
 */
export function useBossTickets({ status, user, getToken, applyBalance, refresh }: Pick<UseAuthUser, "status" | "user" | "getToken" | "applyBalance" | "refresh">, inArena: boolean): BossTickets {
  const signedIn = status === "authenticated";
  const userId = user?.id;
  const store = useMemo(
    () => createTicketStore({ getToken: signedIn ? getToken : () => undefined, userId, onBalance: applyBalance, refreshBalance: refresh }),
    [signedIn, userId, getToken, applyBalance, refresh]
  );
  const state = useSyncExternalStore(store.subscribe, store.get, store.get);

  useEffect(() => {
    const stop = store.run();
    window.addEventListener("online", store.wake);
    return () => {
      window.removeEventListener("online", store.wake);
      stop();
    };
  }, [store]);

  const asks = inArena && status !== "loading";
  useEffect(() => {
    if (!asks) return;
    store.wake();
    void store.load();
  }, [store, asks]);

  return useMemo(() => ({ ...state, load: store.load, buy: store.buy, start: store.start, finish: store.finish }), [state, store]);
}
