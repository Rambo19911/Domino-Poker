"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";
import { keepSeen, lookForNews } from "./seenNews";

/** Who reads: an account, or a guest. */
export type Reader = Pick<UseAuthUser, "status" | "getToken"> & { readonly user: { readonly id: string } | null };

export interface UnreadNews {
  /** The dot: a version with something for players is newer than the last one this reader saw. */
  readonly unread: boolean;
  /** The list opens: the dot goes at once. */
  readonly open: () => void;
  /** The list is shown from this version down: it counts as seen from now on. */
  readonly shown: (newest: string) => void;
}

/** Looks for unread release notes once for each reader: as the lobby opens, and as an account comes or goes. */
export function useUnreadNews({ status, user, getToken }: Reader): UnreadNews {
  const [unread, setUnread] = useState(false);
  const opened = useRef(false);
  const userId = user?.id;

  useEffect(() => {
    if (status === "loading") return;
    let current = true;
    opened.current = false;
    void lookForNews(getToken()).then((found) => {
      if (current && !opened.current) setUnread(found);
    });
    return () => {
      current = false;
      setUnread(false);
    };
  }, [status, userId, getToken]);

  const open = useCallback(() => {
    opened.current = true;
    setUnread(false);
  }, []);
  const shown = useCallback((newest: string) => keepSeen(newest, getToken()), [getToken]);
  return { unread, open, shown };
}
