"use client";

import type { DailyRewards, WheelView } from "@domino-poker/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import { apiDailyRewards, apiSpinWheel, type SpinReply } from "./rewardsApi";
import { spinsEndAt } from "./wheelView";

/** How long to wait before the new day's spins are asked for again, when the server did not answer. */
const RETRY_MS = 30_000;

interface Known {
  readonly rewards: DailyRewards;
  /** The next UTC midnight by the device's clock: the seconds of an answer count from the moment it came. */
  readonly resetAt: number;
}

/**
 * What waits for the account today: read when an account comes, when `refreshSignal` changes (a game was
 * finished) and when the spins on the screen end, at midnight and after the hour of grace. A guest has none.
 */
export function useDailyRewards(getToken: () => string | undefined, enabled: boolean, refreshSignal = 0) {
  const [known, setKnown] = useState<Known | null>(null);
  /** The number of the last question: an older answer must not write over a newer one. */
  const asked = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    const id = ++asked.current;
    const token = getToken();
    if (token === undefined) {
      setKnown(null);
      return;
    }
    const answer = await apiDailyRewards(token);
    if (answer.ok && id === asked.current) {
      setKnown({ rewards: answer.data, resetAt: Date.now() + answer.data.secondsUntilReset * 1000 });
    }
  }, [getToken]);

  useEffect(() => {
    if (enabled) {
      void refresh();
      return;
    }
    asked.current++;
    setKnown(null);
  }, [enabled, refreshSignal, refresh]);

  const endsAt = known && spinsEndAt(known.rewards, known.resetAt);

  useAskAt(endsAt, refresh);

  const spin = useCallback(
    async (ref: string): Promise<SpinReply> => {
      const token = getToken();
      if (token === undefined) return { kind: "failed" };
      const reply = await apiSpinWheel(token, ref);
      const wheel = wheelOf(reply);
      if (wheel !== null) {
        // What was asked before the spin was made does not know of it.
        asked.current++;
        setKnown((before) => before && { ...before, rewards: { ...before.rewards, wheel } });
      }
      return reply;
    },
    [getToken]
  );

  return { rewards: known?.rewards ?? null, endsAt, refresh, spin };
}

/** Asks when the instant comes, and again until another one is known. */
function useAskAt(instant: number | null, refresh: () => Promise<void>): void {
  useEffect(() => {
    if (instant === null) return undefined;
    let timer = window.setTimeout(ask, Math.max(0, instant - Date.now()));
    function ask(): void {
      timer = window.setTimeout(ask, RETRY_MS);
      void refresh();
    }
    return () => window.clearTimeout(timer);
  }, [instant, refresh]);
}

function wheelOf(reply: SpinReply): WheelView | null {
  switch (reply.kind) {
    case "spun":
      return reply.answer.wheel;
    case "gone":
      return reply.wheel;
    case "failed":
      return null;
  }
}
