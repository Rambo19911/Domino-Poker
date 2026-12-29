"use client";

import type { MyTeam, social } from "@domino-poker/shared";

import type { UseAuthUser } from "../auth/useAuthUser";
import { useKnown, useLatestAnswer } from "../friends/latestAnswer";
import { useSocial, useSocialNews } from "../social/useSocial";
import { useSwitches } from "../switches/useSwitches";
import { mine } from "./mine";

/** The player's own team, as far as the lobby shows it. `crest`: its code. */
export type OwnTeam = Pick<Extract<MyTeam, { readonly role: "member" }>, "name" | "tag" | "crest">;

/** What the crest in the lobby shows of the server's answer. */
export interface TeamOnCrest {
  /** Nothing of this can change any more by an answer that is still on its way: until then the crest is an empty place. */
  readonly isKnown: boolean;
  /** `null`: they are in none. */
  readonly team: OwnTeam | null;
  /** Their last team is over for them, and they have not read how. */
  readonly hasEnded: boolean;
}

/** What is told so often while the team is used, and changes neither its crest nor whose it is. */
const NOT_ON_THE_CREST: ReadonlySet<string> = new Set(["bank", "crystal", "applications"]);

function isCrestNews(message: social.ServerMessage): boolean {
  // A line that opens again has missed what was told meanwhile.
  return message.type === "SOCIAL_STATE" || (message.type === "SOCIAL_TEAM_CHANGED" && !NOT_ON_THE_CREST.has(message.what));
}

/**
 * The team of whoever plays, for the lobby; once for the whole screen. What the team gives them is in their purse there at
 * once. `isScreenOpen`: the screen of Teams lies over it, and asks for both.
 */
export function useOwnTeam(auth: Pick<UseAuthUser, "status" | "getToken" | "applyBalance" | "refresh">, isScreenOpen: boolean): TeamOnCrest {
  usePurseNews(auth);
  const { isSettled, isOn } = useSwitches();
  const token = tokenOf(auth);
  const { hasFailed } = useLatestAnswer(mine, isSettled && isOn("teams") && !isScreenOpen ? token : null, isCrestNews);
  const said = useKnown(mine, token);
  const isAnswered = token === null || said !== null || hasFailed;
  return { isKnown: auth.status !== "loading" && isSettled && isAnswered, ...shownOf(said) };
}

/** Coins come without a press of the player's: the server says how many there are now. */
function usePurseNews({ applyBalance, refresh }: Pick<UseAuthUser, "applyBalance" | "refresh">): void {
  // At the line's first word the page has just asked by itself. A line that is back has missed what was told meanwhile.
  const wasOpen = useSocial((now) => now !== null);
  useSocialNews((message) => {
    if (message.type === "SOCIAL_COINS") applyBalance(message.balance);
    if (message.type === "SOCIAL_STATE" && wasOpen) refresh();
  });
}

const tokenOf = ({ status, getToken }: Pick<UseAuthUser, "status" | "getToken">): string | null => (status === "authenticated" && getToken()) || null;

function shownOf(said: MyTeam | null): Pick<TeamOnCrest, "team" | "hasEnded"> {
  if (said === null) return { team: null, hasEnded: false };
  return said.role === "none" ? { team: null, hasEnded: said.ended !== null } : { team: said, hasEnded: false };
}
