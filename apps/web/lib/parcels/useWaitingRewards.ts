"use client";

import { useEffect, useState } from "react";

import type { useDailyTasks } from "../daily/useDailyTasks";
import { useIsPhonePortrait } from "../mobileStage";
import { useRewardClaim, type ClaimAnswer } from "../weekly/useRewardClaim";
import type { useWeeklyTasks } from "../weekly/useWeeklyTasks";
import { waitingRewards, type WaitingReward } from "./waiting";

/** What an opened box was paid: the server's sum, and for how many tasks. */
export interface Paid {
  readonly coins: number;
  readonly tasks: number;
}

export interface WaitingRewards {
  /** The one that stands in the lobby; the others come after it. */
  readonly reward: WaitingReward | undefined;
  readonly more: number;
  /** It stands beside the purse, and not in the top row. */
  readonly onPhone: boolean;
  /** What the purse shows: without the coins that are still on their way to it. */
  readonly purse: number | null;
  /** Claims it. Null: nothing was paid. */
  readonly open: (reward: WaitingReward) => Promise<Paid | null>;
  readonly onArrived: (coins: number) => void;
  /** It is gone, or stands shut again: the next one can come, and the purse has all that was paid. */
  readonly onOver: () => void;
}

interface Account {
  readonly isAuthed: boolean;
  readonly balance: number | null;
  readonly applyBalance: (balance: number) => void;
  /** Asks the server for the coins again. */
  readonly refresh: () => void;
}

/** The box at hand. It stays the same while it opens, whatever the lists of tasks say meanwhile. */
interface Opening {
  readonly reward: WaitingReward;
  readonly onPhone: boolean;
  readonly paid: number;
  /** So many of the paid coins have come into the purse. */
  readonly home: number;
}

/** A parcel has sounds of its own. */
const SILENT = { play: () => undefined };

/** Claims one after the other, up to the first that gets no answer: what comes after that one still waits. */
async function answersOf(tasks: readonly string[], claim: (id: string) => Promise<ClaimAnswer | null>, onLost: () => void): Promise<readonly ClaimAnswer[]> {
  const answers: ClaimAnswer[] = [];
  for (const id of tasks) {
    const answer = await claim(id);
    if (answer === null) {
      onLost();
      break;
    }
    answers.push(answer);
  }
  return answers;
}

/** A reward that was taken elsewhere pays nothing. */
function paidBy(answers: readonly ClaimAnswer[]): Paid | null {
  const paid = answers.filter(({ awarded }) => awarded > 0);
  return paid.length === 0 ? null : { coins: paid.reduce((sum, { awarded }) => sum + awarded, 0), tasks: paid.length };
}

/** The server's sum without what is still on its way. Never below nothing: it may have been spent elsewhere meanwhile. */
function purseWithout(balance: number | null, opening: Opening | null): number | null {
  if (balance === null || opening === null) return balance;
  return Math.max(0, balance - (opening.paid - opening.home));
}

/**
 * The rewards that wait in the lobby, and what a press on the first of them does. The server's word is the only truth:
 * how much was paid, and what is in the purse.
 */
export function useWaitingRewards(daily: ReturnType<typeof useDailyTasks>, weekly: ReturnType<typeof useWeeklyTasks>, account: Account): WaitingRewards {
  const { isAuthed, balance, applyBalance, refresh } = account;
  const [opening, setOpening] = useState<Opening | null>(null);
  const isPhone = useIsPhonePortrait();
  const change = (to: (now: Opening) => Partial<Opening>): void => setOpening((now) => now && { ...now, ...to(now) });
  // In one step with the balance: these coins are in it, and not yet seen to come in.
  const { run } = useRewardClaim(SILENT, applyBalance, (coins) => change(({ paid }) => ({ paid: paid + coins })));
  // Who has logged out has no box, not even one that is open.
  useEffect(() => {
    if (!isAuthed) setOpening(null);
  }, [isAuthed]);

  const open: WaitingRewards["open"] = async (reward) => {
    setOpening({ reward, onPhone: isPhone, paid: 0, home: 0 });
    const { claim } = reward.of === "daily" ? daily : weekly;
    // Without an answer it may have been paid all the same: the purse is asked for again.
    return paidBy(await answersOf(reward.tasks, (id) => run(id, claim), refresh));
  };

  const waiting = waitingRewards(daily.state, weekly.state);
  const reward = opening?.reward ?? waiting[0];
  return {
    reward,
    more: waiting.filter(({ id }) => id !== reward?.id).length,
    onPhone: opening?.onPhone ?? isPhone,
    purse: purseWithout(balance, opening),
    open,
    onArrived: (home) => change(() => ({ home })),
    onOver: () => setOpening(null)
  };
}
