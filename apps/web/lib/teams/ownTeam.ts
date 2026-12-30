"use client";

import type { MyTeam, social } from "@domino-poker/shared";
import { useEffect, useMemo } from "react";

import type { UseAuthUser } from "../auth/useAuthUser";
import { beat, bringCoin, coinFlight, landsIn, seenAt } from "../effects/coinFlight";
import { useKnown, useLatestAnswer } from "../friends/latestAnswer";
import { useSocial, useSocialNews } from "../social/useSocial";
import { useSwitches } from "../switches/useSwitches";
import { RIM_CREST_WIDTH } from "./crest";
import { isNextNear, knownLevel, type TeamAhead } from "./crystal";
import { mine } from "./mine";
import { useSteadyCrest } from "./useSteadyCrest";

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

type Purse = Pick<UseAuthUser, "balance" | "applyBalance" | "refresh">;

/** The team of whoever plays, for the lobby; once for the whole screen. `isScreenOpen`: the screen of Teams lies over it, and asks for it. */
export function useOwnTeam(auth: Pick<UseAuthUser, "status" | "getToken">, isScreenOpen: boolean): TeamOnCrest {
  const { isSettled, isOn } = useSwitches();
  const token = tokenOf(auth);
  const { hasFailed } = useLatestAnswer(mine, isSettled && isOn("teams") && !isScreenOpen ? token : null, isCrestNews);
  const said = useKnown(mine, token);
  const isAnswered = token === null || said !== null || hasFailed;
  const shown = useShown(token, said);
  const hasTeam = shown.team !== null;
  useEffect(() => (hasTeam ? bringCoin() : undefined), [hasTeam]);
  return { isKnown: auth.status !== "loading" && isSettled && isAnswered, ...shown };
}

const WIDTHS = [RIM_CREST_WIDTH];

/** The player's team, for what is loaded ahead; `null`: they are in none; `undefined`: nobody knows yet, or Teams is switched off. The lobby asks for it (`useOwnTeam`). */
export function useTeamAhead({ status, token }: Pick<UseAuthUser, "status" | "token">): TeamAhead | null | undefined {
  const { isSettled, isOn } = useSwitches();
  const said = useKnown(mine, token);
  const ahead = useAheadOf(said === null || said.role === "none" ? null : said);
  if (status === "loading" || !isSettled || !isOn("teams")) return undefined;
  return token !== null && said === null ? undefined : ahead;
}

/** The same object for as long as the same pictures are to come. */
function useAheadOf(team: Parameters<typeof isNextNear>[0] | null): TeamAhead | null {
  const level = team?.level;
  const known = team === null ? 0 : knownLevel(team);
  const isNear = team !== null && isNextNear(team);
  return useMemo(() => (level === undefined ? null : { level, known, isNextNear: isNear }), [level, known, isNear]);
}

function crestIn(said: MyTeam | null): string | null | undefined {
  if (said === null) return undefined;
  return said.role === "none" ? null : said.crest;
}

/**
 * Coins come without a press of the player's: the server says how many there are now. Once for the whole page, for they come
 * at a table too, and who goes back to the lobby from one of the cup's does not ask again.
 */
export function usePurseNews({ balance, applyBalance, refresh }: Purse): void {
  // At the line's first word the page has just asked by itself. A line that is back has missed what was told meanwhile.
  const wasOpen = useSocial((now) => now !== null);
  useSocialNews((message) => {
    if (message.type === "SOCIAL_COINS") {
      applyBalance(message.balance);
      if (balance !== null && message.by === undefined) intoPurse(message.balance - balance);
    }
    if (message.type === "SOCIAL_STATE" && wasOpen) refresh();
  });
}

/** The team has given them: they fly from its crest into the purse, where nothing lies over the two. */
function intoPurse(coins: number): void {
  if (coins <= 0 || document.querySelector('[aria-modal="true"], .cupArena') !== null) return;
  const purse = document.querySelector(".lobbyProfileBalance");
  coinFlight([...document.querySelectorAll(".lobbyCrest > .crestPicture")].find((crest) => seenAt(crest) !== null) ?? null, [purse], coins);
  beat(purse, landsIn(purse));
}

const tokenOf = ({ status, getToken }: Pick<UseAuthUser, "status" | "getToken">): string | null => (status === "authenticated" && getToken()) || null;

/** Another crest of the team comes when its picture is here; until then the last one stays. */
function useShown(token: string | null, said: MyTeam | null): Pick<TeamOnCrest, "team" | "hasEnded"> {
  const crest = useSteadyCrest(said === null ? null : token, crestIn(said) ?? null, WIDTHS);
  if (said === null) return { team: null, hasEnded: false };
  if (said.role === "none") return { team: null, hasEnded: said.ended !== null };
  return { team: crest === null ? null : { ...said, crest }, hasEnded: false };
}
