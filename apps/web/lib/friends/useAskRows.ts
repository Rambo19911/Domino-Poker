"use client";

import type { FriendLists, PublicKey, social } from "@domino-poker/shared";
import { useCallback, useMemo, useState } from "react";

import { betweenIn, firstRows, rowsAfter, type Between } from "./askRows";

/**
 * Who stands over the friends while the window is open. Nobody comes and no row closes up while the hand `isBusy` in the
 * list: a tick that slides under it would make a friend of somebody else. `markSeen`: the moment of becoming friends is over.
 */
export function useAskRows(lists: FriendLists, isBusy: boolean) {
  const [held, setHeld] = useState(() => firstRows(lists));
  const now = isBusy ? held : rowsAfter(held, lists);
  if (now !== held) setHeld(now);
  const rows = useMemo((): readonly { readonly person: social.Person; readonly between: Between }[] => {
    const between = betweenIn(lists);
    return now.rows.map((person) => ({ person, between: between(person) }));
  }, [now.rows, lists]);
  const markSeen = useCallback((u: PublicKey) => setHeld((before) => ({ ...before, seen: new Set(before.seen).add(u) })), []);
  return { rows, markSeen };
}
