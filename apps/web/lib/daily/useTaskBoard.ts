"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { AuthResult } from "../auth/authApi";
import { tellOtherTabs } from "./otherTabs";

/** How long to wait before the new day's or week's tasks are asked for again, when the server did not answer. */
const RETRY_MS = 30_000;

/** What the server says of a list of tasks, the day's or the week's. */
interface TaskBoard {
  /** Counted from the answer, so it is of use only together with the moment the answer came. */
  readonly secondsUntilReset: number;
  readonly anyClaimable: boolean;
}

/** The two calls to the server; the same two functions for as long as the screen lives. */
export interface TaskBoardApi<Board, Claim> {
  readonly load: (token: string) => Promise<AuthResult<Board>>;
  readonly claim: (token: string, taskId: string) => Promise<AuthResult<Claim>>;
}

/**
 * A list of tasks for the lobby: read when an account comes, when `refreshSignal` changes (a game
 * against bots was written down, perhaps after the lobby had already read) and when its day or week
 * ends while the lobby stays open. A guest has none.
 */
export function useTaskBoard<Board extends TaskBoard, Claim extends { readonly state: Board }>(
  api: TaskBoardApi<Board, Claim>,
  getToken: () => string | undefined,
  enabled: boolean,
  refreshSignal: number
) {
  const [state, setState] = useState<Board | null>(null);
  /** When the day or week of the state ends, by the device's clock. */
  const [resetAt, setResetAt] = useState<number | null>(null);
  /** The number of the last question: an older one that is answered later must not write over it. */
  const reqRef = useRef(0);

  const show = useCallback((next: Board | null): void => {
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
    const answer = await api.load(token);
    if (id === reqRef.current && answer.ok) {
      show(answer.data);
    }
  }, [api, getToken, show]);

  useEffect(() => {
    if (enabled) {
      void refresh();
    } else {
      reqRef.current++;
      show(null);
    }
  }, [enabled, refreshSignal, refresh, show]);

  useEffect(() => {
    if (resetAt === null) return undefined;
    let timer = window.setTimeout(ask, Math.max(0, resetAt - Date.now()));
    function ask(): void {
      timer = window.setTimeout(ask, RETRY_MS);
      void refresh();
    }
    return () => window.clearTimeout(timer);
  }, [resetAt, refresh]);

  /** Collects a reward: the answer with the new balance, or null when there was none to collect. */
  const claim = useCallback(
    async (taskId: string): Promise<Claim | null> => {
      const token = getToken();
      if (!token) {
        return null;
      }
      const id = ++reqRef.current;
      const answer = await api.claim(token, taskId);
      if (answer.ok) {
        tellOtherTabs();
        if (id === reqRef.current) {
          show(answer.data.state);
        } else {
          // Something was asked meanwhile, and that answer may be from before this claim.
          void refresh();
        }
        return answer.data;
      }
      // The server knows better what can be collected.
      await refresh();
      return null;
    },
    [api, getToken, refresh, show]
  );

  return { state, resetAt, anyClaimable: state?.anyClaimable ?? false, claim, refresh };
}
