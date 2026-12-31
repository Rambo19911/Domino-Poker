"use client";

import { league } from "@domino-poker/shared";
import { useCallback, useEffect, useState } from "react";

import { LatestAnswer, useLatestAnswer } from "../friends/latestAnswer";
import { useLiveConnection } from "../live/LiveConnection";
import type { SharedConnection } from "../live/sharedConnection";
import { jitteredDelay } from "../mp/MultiplayerClient";

/** `ahead`: by so many milliseconds the server's clock was before this page's when the answer came. */
type Timed<Said> = Said & { readonly ahead: number };
export type MyLeagueNow = Timed<league.MyLeague>;

/** What the server says of the player's own week, and of their group. One of each for the page: no two places of it show different answers. */
export const myLeague = new LatestAnswer<MyLeagueNow>(
  "/league/me",
  league.myLeagueSchema.transform((said) => ({ ...said, ahead: said.status === "open" ? said.serverNow - Date.now() : 0 }))
);
export const myGroup = new LatestAnswer<league.LeagueGroupTable>("/league/group", league.leagueGroupSchema);

/** What nobody tells the page is asked for again after so long at the most. Chance cuts it: at midnight all pages ask. */
const ASK_AGAIN_MS = 12_000;

export interface LeagueNow {
  /** Null: not known yet. */
  readonly me: MyLeagueNow | null;
  /** Null: not known yet. Without rows: the player has not begun the week, and is in no group. */
  readonly group: league.LeagueGroupTable | null;
  /** The last question after the own week was not answered. What is known stays. */
  readonly hasFailed: boolean;
  /** The server's clock. */
  readonly now: () => number;
  readonly refresh: () => void;
}

/**
 * The player's week and their group, for the league's window and its table: asked for as the reader comes, and again when
 * the server says on the games' line that the day is over, when that line is back after a break, when an answer says that
 * something is still counted or does not come, when the day ends, when the player comes back to the page, and when the
 * league is switched on or off.
 */
export function useLeague(token: string | null): LeagueNow {
  const mine = useLatestAnswer(myLeague, token, isSwitched);
  const ours = useLatestAnswer(myGroup, token, isSwitched);
  const refresh = useBoth(mine.refresh, ours.refresh);

  const connection = useLiveConnection();
  useEffect(() => connection?.onLeagueFrame((frame) => {
    if (league.serverMessageSchema.safeParse(frame).data?.type === "LEAGUE_OVER") refresh();
  }), [connection, refresh]);
  useAfterBreak(connection, refresh);
  useBackAtPage(refresh);

  const me = mine.said;
  const ahead = me?.ahead ?? 0;
  const now = useCallback(() => Date.now() + ahead, [ahead]);
  useAskAgain(me, mine.hasFailed || ours.hasFailed, refresh);
  return { me, group: ours.said, hasFailed: mine.hasFailed, now, refresh };
}

/** What was told while the line was broken nobody has heard. */
function useAfterBreak(connection: SharedConnection | null, refresh: () => void): void {
  useEffect(() => {
    let isBroken = false;
    return connection?.onLink((link) => {
      if (link === "lost") isBroken = true;
      if (link !== "open" || !isBroken) return;
      isBroken = false;
      refresh();
    });
  }, [connection, refresh]);
}

/** The day may have been played on another device meanwhile: only the pages at its table are told of that. */
function useBackAtPage(refresh: () => void): void {
  useEffect(() => {
    const look = (): void => {
      if (document.visibilityState !== "hidden") refresh();
    };
    document.addEventListener("visibilitychange", look);
    return () => document.removeEventListener("visibilitychange", look);
  }, [refresh]);
}

const isSwitched = ({ type }: { readonly type: string }): boolean => type === "SOCIAL_SWITCHES";

const useBoth = (one: () => void, other: () => void): (() => void) =>
  useCallback(() => {
    one();
    other();
  }, [one, other]);

/** Asks when what is known is no longer so, as often as that is needed. */
function useAskAgain(me: MyLeagueNow | null, hasFailed: boolean, refresh: () => void): void {
  const [times, setTimes] = useState(0);
  useEffect(() => {
    const holds = hasFailed ? 0 : me && holdsFor(me);
    if (holds === null) return undefined;
    const timer = setTimeout(() => {
      refresh();
      setTimes(times + 1);
    }, holds + jitteredDelay(ASK_AGAIN_MS, Math.random()));
    return () => clearTimeout(timer);
  }, [me, hasFailed, times, refresh]);
}

/** For so long nothing of it changes by itself. */
function holdsFor(me: MyLeagueNow): number {
  if (me.status === "counting" || me.days.some(({ state }) => state === "counting")) return 0;
  return Math.max(0, me.dayEndsAt - (Date.now() + me.ahead));
}
