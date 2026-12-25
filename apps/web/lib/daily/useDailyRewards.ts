"use client";

import type { DailyRewards, TreeView, WheelView } from "@domino-poker/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import type { AuthResult } from "../auth/authApi";
import { apiCollectFruit, apiDailyRewards, apiGrowTree, apiSpinWheel, type SpinReply } from "./rewardsApi";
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
  /** What was done since that question: its answer may not know of it. */
  const since = useRef<Partial<DailyRewards>>({});

  const refresh = useCallback(async (): Promise<void> => {
    const id = ++asked.current;
    since.current = {};
    const token = getToken();
    if (token === undefined) {
      setKnown(null);
      return;
    }
    const answer = await apiDailyRewards(token);
    if (answer.ok && id === asked.current) {
      setKnown({ rewards: { ...answer.data, ...since.current }, resetAt: Date.now() + answer.data.secondsUntilReset * 1000 });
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

  /** After something was done: it told its own half, the other may still come from a question under way. */
  const takeOver = useCallback((changed: Pick<DailyRewards, "wheel"> | Pick<DailyRewards, "tree">): void => {
    since.current = { ...since.current, ...changed };
    setKnown((before) => before && { ...before, rewards: { ...before.rewards, ...changed } });
  }, []);

  const spin = useCallback(
    async (ref: string): Promise<SpinReply> => {
      const token = getToken();
      if (token === undefined) return { kind: "failed" };
      const reply = await apiSpinWheel(token, ref);
      const wheel = wheelOf(reply);
      if (wheel !== null) takeOver({ wheel });
      return reply;
    },
    [getToken, takeOver]
  );

  const askTree = useCallback(
    async <Answer extends { readonly tree: TreeView }>(ask: (token: string) => Promise<AuthResult<Answer>>): Promise<AuthResult<Answer>> => {
      const token = getToken();
      if (token === undefined) return { ok: false, status: 401, error: "unauthorized" };
      const reply = await ask(token);
      if (reply.ok) takeOver({ tree: reply.data.tree });
      return reply;
    },
    [getToken, takeOver]
  );
  const collectFruit = useCallback(() => askTree(apiCollectFruit), [askTree]);
  const growTree = useCallback((step: number) => askTree((token) => apiGrowTree(token, step)), [askTree]);

  return { rewards: known?.rewards ?? null, endsAt, resetAt: known?.resetAt ?? null, refresh, spin, collectFruit, growTree };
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
