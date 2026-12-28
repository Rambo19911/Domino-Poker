"use client";

import { useEffect, useState } from "react";

import { fetchLists, knownLists, ownCodeIn } from "../../lib/friends/useFriendLists";
import { useSocialNews } from "../../lib/social/useSocial";

/** The code of the player's own link. Null for a guest, and while it is not known: a link is good without it, and nobody waits for it. */
export function useOwnCode(token: string | null): string | null {
  // How often to ask, and to look again at what is known.
  const [times, setTimes] = useState(0);
  const code = ownCodeIn(knownLists(token));

  // The line has opened anew: an answer may have been lost with the one before.
  useSocialNews(({ type }) => {
    if (type === "SOCIAL_STATE" && code === null) setTimes((before) => before + 1);
  });
  const [, setAnswers] = useState(0);
  useEffect(() => {
    if (token === null || code !== null) return undefined;
    let isOver = false;
    void fetchLists(token).then(() => {
      if (!isOver) setAnswers((before) => before + 1);
    });
    return () => {
      isOver = true;
    };
  }, [token, code, times]);

  return code;
}
