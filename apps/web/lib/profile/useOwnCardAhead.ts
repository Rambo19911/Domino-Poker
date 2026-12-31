"use client";

import type { PublicLoadout } from "@domino-poker/shared";
import { useEffect } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";
import { viewer } from "../friends/viewer";
import { whenIdle } from "../idle";
import { useSwitches } from "../switches/useSwitches";
import { ownPlayerCard } from "./playerCard";

/** What the lobby asks the server on coming back comes first, and changes that follow each other make one question. */
const SETTLE_MS = 1_000;

/**
 * Has the player's own card at hand before it is opened: asked for when the lobby is at rest,
 * and again after whatever may have changed it. `user` is a new one with each answer about
 * the account, which follows every game.
 */
export function useOwnCardAhead({ token, user }: Pick<UseAuthUser, "token" | "user">, worn: PublicLoadout | undefined, inLobby: boolean): void {
  const key = user?.publicKey;
  const { isSettled, isOn } = useSwitches();
  const hasLeague = isOn("league");
  useEffect(() => {
    viewer.is(token === null || key === undefined ? null : { token, key });
    return () => viewer.is(null);
  }, [token, key]);
  useEffect(() => {
    if (!inLobby || !isSettled || token === null || user === null) return undefined;
    return whenIdle(() => void ownPlayerCard(user.publicKey, token).load(hasLeague), SETTLE_MS);
  }, [inLobby, token, user, worn, isSettled, hasLeague]);
}
