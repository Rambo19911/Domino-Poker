"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  apiClaimWeeklyTask,
  apiWeeklyTasks,
  type WeeklyClaimView,
  type WeeklyTasksView
} from "./weeklyApi";

/** How long to wait before the new week's tasks are asked for again, when the server did not answer. */
const RETRY_MS = 30_000;

/**
 * Nedēļas uzdevumu stāvokļa hooks lobija ekrānam. Mirror `useDailyTasks`. Ielasa, kad lietotājs
 * ir autentificēts (mount + kad `refreshSignal` mainās). SP progress: AppShell palielina
 * `refreshSignal` PĒC `/sp/complete` (lobijs var būt remontējies pirms ieraksta). MP progress:
 * uzdevumu dialogs dzīvo TIKAI galvenajā lobby, un MP spēle prasa pāriet uz `mp-lobby` ekrānu →
 * atgriežoties LobbyScreen remountējas un šis hooks fetcho no jauna (nav atsevišķa MP `GAME_OVER`
 * bump). Anonīmiem: no-op. Countdown atskaitās lokāli dialogā. Secības sargs (`reqRef`): lēns vecs
 * pieprasījums NEDRĪKST pārrakstīt jaunāku stāvokli.
 */
export function useWeeklyTasks(
  getToken: () => string | undefined,
  enabled: boolean,
  refreshSignal = 0
) {
  const [state, setState] = useState<WeeklyTasksView | null>(null);
  /** When the week of the state ends, by the device's clock. */
  const [resetAt, setResetAt] = useState<number | null>(null);
  const reqRef = useRef(0);

  const show = useCallback((next: WeeklyTasksView | null): void => {
    setState(next);
    setResetAt(next === null ? null : Date.now() + next.secondsUntilReset * 1000);
  }, []);

  const refresh = useCallback(async (): Promise<void> => {
    const token = getToken();
    const id = ++reqRef.current;
    if (!token) {
      show(null);
      return;
    }
    const res = await apiWeeklyTasks(token);
    if (id !== reqRef.current) {
      return; // novecojis — jaunāks izsaukums jau notiek/pabeidzās
    }
    if (res.ok) {
      show(res.data);
    }
  }, [getToken, show]);

  useEffect(() => {
    if (enabled) {
      void refresh();
    } else {
      reqRef.current++; // izlogošanās → atzīmē lidojumā esošos par novecojušiem
      show(null);
    }
  }, [enabled, refreshSignal, refresh, show]);

  // The week ends while the lobby stays open: the new week's tasks take the place of the old.
  useEffect(() => {
    if (resetAt === null) return undefined;
    let timer = window.setTimeout(ask, Math.max(0, resetAt - Date.now()));
    function ask(): void {
      timer = window.setTimeout(ask, RETRY_MS);
      void refresh();
    }
    return () => window.clearTimeout(timer);
  }, [resetAt, refresh]);

  /** Savāc balvu; pie veiksmes atjaunina stāvokli un atgriež rezultātu (jaunā bilance). */
  const claim = useCallback(
    async (taskId: string): Promise<WeeklyClaimView | null> => {
      const token = getToken();
      if (!token) {
        return null;
      }
      const id = ++reqRef.current;
      const res = await apiClaimWeeklyTask(token, taskId);
      if (res.ok) {
        if (id === reqRef.current) {
          show(res.data.state);
        }
        return res.data;
      }
      await refresh();
      return null;
    },
    [getToken, refresh, show]
  );

  return {
    state,
    resetAt,
    anyClaimable: state?.anyClaimable ?? false,
    claim,
    refresh
  };
}
