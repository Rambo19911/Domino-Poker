"use client";

import { useRef, useState } from "react";

import type { AudioSettings } from "../useAudioSettings";

/** What every claim answers with: the balance after it, and what it added (nothing, when the reward was claimed before). */
interface ClaimAnswer {
  readonly balance: number;
  readonly awarded: number;
}

export interface RewardClaim {
  /** The task whose reward is on its way. */
  readonly claiming: string | null;
  /** The last claim did not get through. */
  readonly failed: boolean;
  readonly forget: () => void;
  readonly run: (taskId: string, claim: (taskId: string) => Promise<ClaimAnswer | null>) => Promise<void>;
}

/**
 * The one way a player takes a task's reward, in the tasks dialog and in the
 * Boss Arena: one claim at a time, the new balance shown, and the coins heard
 * only when some were added. The server pays a reward once, however often and
 * from however many tabs it is asked for.
 */
export function useRewardClaim(audio: Pick<AudioSettings, "play">, onBalanceChange: (balance: number) => void): RewardClaim {
  const [claiming, setClaiming] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const busy = useRef(false);

  const run: RewardClaim["run"] = async (taskId, claim) => {
    if (busy.current) return;
    busy.current = true;
    setFailed(false);
    setClaiming(taskId);
    audio.play("uiClick");
    const answer = await claim(taskId);
    busy.current = false;
    setClaiming(null);
    if (answer === null) {
      setFailed(true);
      return;
    }
    onBalanceChange(answer.balance);
    if (answer.awarded > 0) audio.play("coinClaim");
  };

  return { claiming, failed, forget: () => setFailed(false), run };
}
