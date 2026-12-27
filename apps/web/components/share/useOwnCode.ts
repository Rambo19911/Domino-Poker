"use client";

import { friendListsSchema, inviteCodeSchema } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import { jsonInit, requestJson } from "../../lib/auth/authApi";
import { useSocialNews } from "../../lib/social/useSocial";

const codeIn = friendListsSchema.pick({ code: true }).extend({ code: inviteCodeSchema });

async function fetchOwnCode(token: string): Promise<string | null> {
  const answer = await requestJson<unknown>("/friends", jsonInit("GET", undefined, token));
  return answer.ok ? (codeIn.safeParse(answer.data).data?.code ?? null) : null;
}

/** The code of the player's own link. Null for a guest, and while it is not known: a link is good without it, and nobody waits for it. */
export function useOwnCode(token: string | null): string | null {
  const [known, setKnown] = useState<{ readonly token: string; readonly code: string } | null>(null);
  const [times, setTimes] = useState(0);
  const code = known !== null && known.token === token ? known.code : null;

  // The line has opened anew: an answer may have been lost with the one before.
  useSocialNews(({ type }) => {
    if (type === "SOCIAL_STATE" && code === null) setTimes((before) => before + 1);
  });
  useEffect(() => {
    if (token === null) return undefined;
    let isOver = false;
    void fetchOwnCode(token).then((own) => {
      if (!isOver && own !== null) setKnown({ token, code: own });
    });
    return () => {
      isOver = true;
    };
  }, [token, times]);

  return code;
}
