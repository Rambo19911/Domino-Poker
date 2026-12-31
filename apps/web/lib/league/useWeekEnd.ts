"use client";

import { useEffect, useEffectEvent, useState } from "react";

import { usePageSeen } from "../notices/usePageSeen";
import { sawWeek } from "./leagueApi";
import type { OwnWeek } from "./ownWeek";
import { myLeague, type LeagueNow } from "./useLeague";

export type ClosedWeeks = NonNullable<OwnWeek["closed"]>;

/** How the weeks before this one ended, and the highest level the player has ever had. */
export interface EndedWeeks {
  readonly closed: ClosedWeeks;
  readonly bestLevel: number;
}

/** They have ended on the highest level, as never before. Told on whichever level they are by now: who was away since has not seen it either. */
export const isFirstTop = ({ result }: ClosedWeeks): boolean => result?.topWeeks === 1;

export interface WeekEndNow {
  /** To be shown now, before the league's window; null: there is nothing the player has not seen. */
  readonly shown: EndedWeeks | null;
  /** The page knows of something from before, and asks whether another device has shown it since. */
  readonly isAsked: boolean;
  readonly onDone: () => void;
}

/**
 * What the player has not seen yet of the weeks that are over: once, on whichever device they look first. The server hears of it as it
 * is shown, so a page that is closed in the middle does not show it again.
 */
export function useWeekEnd({ me, hasFailed }: Pick<LeagueNow, "me" | "hasFailed">, token: string | null): WeekEndNow {
  const [knownBefore] = useState(() => myLeague.known(token));
  const [shown, setShown] = useState<EndedWeeks | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const isLookedAt = usePageSeen();

  const unseen = unseenIn(me, done);
  const isNew = me !== knownBefore;
  // What is shown stays, whatever the server says meanwhile.
  if (shown === null && unseen !== null && isNew && isLookedAt) setShown(unseen);

  const week = shown?.closed.week ?? null;
  useTold(token, week);
  return {
    shown,
    isAsked: shown === null && unseen !== null && !isNew && !hasFailed,
    onDone: () => {
      setDone(week);
      setShown(null);
    }
  };
}

/** The server hears of a week once, as it is shown. */
function useTold(token: string | null, week: string | null): void {
  const tell = useEffectEvent((of: string) => void (token !== null && tellSeen(token, of)));
  useEffect(() => {
    if (week !== null) tell(week);
  }, [week]);
}

/** What the server tells of the weeks before, but for the one that was just read here: `done`. */
function unseenIn(me: LeagueNow["me"], done: string | null): EndedWeeks | null {
  if (me?.status !== "open" || me.closed === null || me.closed.week === done) return null;
  return { closed: me.closed, bestLevel: me.bestLevel };
}

/** Once the server knows, so does the page: the window may be opened again before the next answer. */
async function tellSeen(token: string, week: string): Promise<void> {
  if (!(await sawWeek(token, week))) return;
  const said = myLeague.known(token);
  if (said?.status === "open" && said.closed?.week === week) myLeague.note(token, { ...said, closed: null });
}
