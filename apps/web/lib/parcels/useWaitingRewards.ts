"use client";

import type { ParcelThing } from "@domino-poker/shared";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import type { useDailyTasks } from "../daily/useDailyTasks";
import { useIsPhonePortrait } from "../mobileStage";
import { useSocialNews } from "../social/useSocial";
import type { UsePlayerStore } from "../store/usePlayerStore";
import { useRewardClaim, type ClaimAnswer } from "../weekly/useRewardClaim";
import type { useWeeklyTasks } from "../weekly/useWeeklyTasks";
import type { ParcelKind } from "./parcelKind";
import { arrived, dealt, emptied, EMPTY_ROW, filled, isAtWork, leaves, left, onTheWay, over, paid, pressed, type Row } from "./row";
import { useParcels } from "./useParcels";
import { waitingRewards, type WaitingReward } from "./waiting";
import { putOn } from "./wear";

export interface WaitingRewards {
  readonly row: Row;
  /** The row stands beside the purse, and not among the buttons. As long as a box is open it stays where it was. */
  readonly onPhone: boolean;
  /** What the purse shows: without the coins that are still on their way to it. */
  readonly purse: number | null;
  /** The last box that was pressed has shut again: its coins do not fit into the purse. Until the next press. */
  readonly purseIsFull: boolean;
  /** Puts on what came out of a box. */
  readonly wear: (thing: ParcelThing) => void;
  /** Claims what is in a box, after those that were pressed before it: how much was paid, or null for nothing. For a thing it is 0. */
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
  readonly getToken: () => string | undefined;
  readonly store: Pick<UsePlayerStore, "load" | "wear">;
}

/** A parcel has sounds of its own. */
const SILENT = { play: () => undefined };

/**
 * The rewards that wait in the lobby, and what a press on one of them does. The server's word is the only truth:
 * how much was paid, and what is in the purse. One is claimed at a time, in the order they were pressed in.
 */
export function useWaitingRewards(daily: ReturnType<typeof useDailyTasks>, weekly: ReturnType<typeof useWeeklyTasks>, account: Account): WaitingRewards {
  const { isAuthed, balance, applyBalance, refresh } = account;
  /** What was pressed is claimed one after another: done when all of it is. */
  const line = useRef<Promise<unknown>>(Promise.resolve());
  const laid = useLaid(account, line);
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
    change((now) => (isAuthed ? filled(now, waitingRewards(daily.state, weekly.state, laid.parcels)) : emptied(now)));
  }, [isAuthed, daily.state, weekly.state, laid.parcels, change]);

  const asked = useRef(0);
  // In one step with the balance: these coins are in it, and not yet seen to come in.
  const { run } = useRewardClaim(SILENT, applyBalance, (coins) => change((now) => paid(now, asked.current, coins)));
  const claims: Readonly<Record<WaitingReward["of"], (id: string) => Promise<ClaimAnswer | null>>> = { daily: daily.claim, weekly: weekly.claim, boss: weekly.claim, parcel: laid.open };

  const ask = async (nth: number): Promise<number | null> => {
    const box = change((now) => dealt(now, nth)).boxes.find((one) => one.nth === nth);
    // Whoever pressed it has logged out meanwhile.
    if (box === undefined) return null;
    asked.current = nth;
    const answer = await run(box.reward.id, claims[box.reward.of]);
    // Without an answer it may have been paid all the same: the purse is asked for again.
    if (answer === null) refresh();
    return paidBy(answer, box.reward.kind);
  };
  const open: WaitingRewards["open"] = (nth) => {
    change((now) => pressed(now, nth, isPhone));
    const answer = line.current.then(() => ask(nth));
    line.current = answer;
    return answer;
  };

  return {
    row,
    purseIsFull: laid.purseIsFull,
    wear: laid.wear,
    onPhone: row.boxes.find(isAtWork)?.onPhone ?? isPhone,
    purse: balance === null ? null : Math.max(0, balance - onTheWay(row)),
    open,
    onArrived: (nth, coins) => change((now) => arrived(now, nth, coins)),
    onLeaves: (nth) => change((now) => leaves(now, nth)),
    onOver: (nth) => change((now) => over(now, nth)),
    onLeft: () => change(left)
  };
}

/** Null when there was nothing left in it. A thing pays nothing, and is in it all the same. */
const paidBy = (answer: ClaimAnswer | null, kind: ParcelKind): number | null => (answer === null || (answer.awarded === 0 && kind !== "egg") ? null : answer.awarded);

/** What the server has laid ready. `line`: done when all that was pressed is claimed. */
function useLaid({ isAuthed, refresh, getToken, store }: Account, line: { readonly current: Promise<unknown> }) {
  const { parcels, refresh: askAgain, open } = useParcels(getToken, isAuthed);
  const [purseIsFull, setPurseIsFull] = useUntilPress();
  // After what was pressed: the news of an opening can come before its answer, and the purse would show the coins twice.
  useSocialNews(({ type }) => {
    if (type !== "SOCIAL_PARCEL" && type !== "SOCIAL_STATE") return;
    void line.current.then(() => {
      if (type === "SOCIAL_PARCEL") refresh();
      return askAgain();
    });
  });
  return {
    parcels,
    purseIsFull,
    open: async (ref: string): Promise<ClaimAnswer | null> => {
      const answer = await open(ref);
      setPurseIsFull(answer === "purse_full");
      return answer === "purse_full" ? null : answer;
    },
    wear: (thing: ParcelThing): void => {
      const token = getToken();
      if (token !== undefined) void putOn(thing, store, token);
    }
  };
}

/** True from when it is set until the next press anywhere. */
function useUntilPress() {
  const [isSet, set] = useState(false);
  useEffect(() => {
    if (!isSet) return undefined;
    const forget = (): void => set(false);
    window.addEventListener("click", forget);
    return () => window.removeEventListener("click", forget);
  }, [isSet]);
  return [isSet, set] as const;
}
