"use client";

import { createContext, useCallback, useContext, useEffect, useSyncExternalStore, type ReactNode } from "react";

import type { SharedConnection } from "./sharedConnection";

const LiveConnectionContext = createContext<SharedConnection | null>(null);

/**
 * Gives the app the one connection of its games and keeps it signed in
 * as the current account. Whatever is inside takes the socket from here; the
 * multiplayer lobby outside it (its tests, for one) opens a socket of its own.
 */
export function LiveConnectionProvider({
  connection,
  token,
  children
}: {
  readonly connection: SharedConnection;
  readonly token: string | null;
  readonly children: ReactNode;
}) {
  useEffect(() => {
    connection.setAuthToken(token);
  }, [connection, token]);
  return <LiveConnectionContext.Provider value={connection}>{children}</LiveConnectionContext.Provider>;
}

/** The app's connection, or null outside the provider. */
export function useLiveConnection(): SharedConnection | null {
  return useContext(LiveConnectionContext);
}

const never = (): boolean => false;

/** Whether the app's line was open and is lost: only then a screen says that it reconnects. */
export function useIsLineDropped(): boolean {
  const connection = useLiveConnection();
  const subscribe = useCallback((listener: () => void) => connection?.onLink(listener) ?? (() => undefined), [connection]);
  return useSyncExternalStore(subscribe, connection?.isDropped ?? never, never);
}
