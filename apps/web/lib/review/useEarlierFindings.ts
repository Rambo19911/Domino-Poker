import { useEffect, useState } from "react";

import { apiMe } from "../auth/authApi";
import type { Findings } from "./gameAnalysis";
import { keptAnalysis } from "./keptAnalyses";
import { recentGames } from "./openReview";

const NONE: readonly Findings[] = [];

/**
 * What was found in the player's other latest games that they have looked at before. Asked of the account:
 * one browser may keep the analyses of several. None until it answers, and none if it does not.
 */
export function useEarlierFindings(matchId: string, getToken: () => string | undefined): readonly Findings[] {
  const [earlier, setEarlier] = useState(NONE);
  useEffect(() => {
    let isLeft = false;
    void findingsBefore(matchId, getToken).then((found) => (isLeft ? undefined : setEarlier(found)));
    return () => {
      isLeft = true;
    };
  }, [matchId, getToken]);
  return earlier;
}

async function findingsBefore(matchId: string, getToken: () => string | undefined): Promise<readonly Findings[]> {
  const token = getToken();
  if (token === undefined) return NONE;
  const me = await apiMe(token);
  if (!me.ok) return NONE;
  const { games } = await recentGames(me.data.user.publicKey, getToken);
  return games.filter(({ source }) => source.matchId !== matchId).flatMap(({ source }) => keptAnalysis(source.matchId) ?? []);
}
