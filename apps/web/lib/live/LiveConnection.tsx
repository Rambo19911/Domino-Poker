"use client";

import { createContext, useContext, useEffect, type ReactNode } from "react";

import type { SharedConnection } from "./sharedConnection";

const LiveConnectionContext = createContext<SharedConnection | null>(null);

/**
 * Gives the app its one connection to the game server and keeps it signed in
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
