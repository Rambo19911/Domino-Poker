"use client";

import { useCallback, useLayoutEffect, useRef, useState } from "react";

import type { useDailyTasks } from "../daily/useDailyTasks";
import { useIsPhonePortrait } from "../mobileStage";
import { useRewardClaim, type ClaimAnswer } from "../weekly/useRewardClaim";
import type { useWeeklyTasks } from "../weekly/useWeeklyTasks";
import { arrived, dealt, emptied, EMPTY_ROW, filled, isAtWork, leaves, left, onTheWay, over, paid, pressed, type Row } from "./row";
import { waitingRewards, type WaitingReward } from "./waiting";

export interface WaitingRewards {
  readonly row: Row;
  /** The row stands beside the purse, and not among the buttons. As long as a box is open it stays where it was. */
  readonly onPhone: boolean;
  /** What the purse shows: without the coins that are still on their way to it. */
  readonly purse: number | null;
  /** Claims what is in a box, after those that were pressed before it: how much was paid, or null for nothing. */
  readonly open: (nth: number) => Promise<number | null>;
  readonly onArrived: (nth: number, coins: number) => void;
  readonly onLeaves: (nth: number) => void;
  /** It is gone, or stands shut again: the purse has all that was paid. */
  readonly onOver: (nth: number) => void;
  /** The boxes are taken off the page, whatever they are at. */
  readonly onLeft: () => void;
}

interface Account {
  readonly isAuthed: boolean;
  readonly balance: number | null;
  readonly applyBalance: (balance: number) => void;
  /** Asks the server for the coins again. */
  readonly refresh: () => void;
}

/** A parcel has sounds of its own. */
const SILENT = { play: () => undefined };

/**
 * The rewards that wait in the lobby, and what a press on one of them does. The server's word is the only truth:
 * how much was paid, and what is in the purse. One is claimed at a time, in the order they were pressed in.
 */
export function useWaitingRewards(daily: ReturnType<typeof useDailyTasks>, weekly: ReturnType<typeof useWeeklyTasks>, account: Account): WaitingRewards {
  const { isAuthed, balance, applyBalance, refresh } = account;
  const isPhone = useIsPhonePortrait();
  const [row, setRow] = useState(EMPTY_ROW);
  // Two presses can come before the page is drawn again: the second one has to know of the first.
  const newest = useRef(row);
  const change = useCallback((to: (now: Row) => Row): Row => {
    newest.current = to(newest.current);
    setRow(newest.current);
    return newest.current;
  }, []);

  // Who has logged out has no box, not even one that is open.
  useLayoutEffect(() => {
    change((now) => (isAuthed ? filled(now, waitingRewards(daily.state, weekly.state)) : emptied(now)));
  }, [isAuthed, daily.state, weekly.state, change]);

  const asked = useRef(0);
  // In one step with the balance: these coins are in it, and not yet seen to come in.
  const { run } = useRewardClaim(SILENT, applyBalance, (coins) => change((now) => paid(now, asked.current, coins)));
  const claims: Readonly<Record<WaitingReward["of"], (id: string) => Promise<ClaimAnswer | null>>> = { daily: daily.claim, weekly: weekly.claim, boss: weekly.claim };

  const ask = async (nth: number): Promise<number | null> => {
    const box = change((now) => dealt(now, nth)).boxes.find((one) => one.nth === nth);
    // Whoever pressed it has logged out meanwhile.
    if (box === undefined) return null;
    asked.current = nth;
    const answer = await run(box.reward.id, claims[box.reward.of]);
    // Without an answer it may have been paid all the same: the purse is asked for again.
    if (answer === null) refresh();
    return answer === null || answer.awarded === 0 ? null : answer.awarded;
  };
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const open: WaitingRewards["open"] = (nth) => {
    change((now) => pressed(now, nth, isPhone));
    const answer = line.current.then(() => ask(nth));
    line.current = answer;
    return answer;
  };

  return {
    row,
    onPhone: row.boxes.find(isAtWork)?.onPhone ?? isPhone,
    purse: balance === null ? null : Math.max(0, balance - onTheWay(row)),
    open,
    onArrived: (nth, coins) => change((now) => arrived(now, nth, coins)),
    onLeaves: (nth) => change((now) => leaves(now, nth)),
    onOver: (nth) => change((now) => over(now, nth)),
    onLeft: () => change(left)
  };
}
