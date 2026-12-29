"use client";

import { useEffect, useEffectEvent, useState } from "react";

import { firstLandsIn } from "../effects/coinFlight";
import { effectsAllowed } from "../effects/motion";
import { readSessionStorage, writeSessionStorage } from "../safeStorage";
import type { InTeam, PartProps } from "./parts";
import { crystalPays, meIn, OPENS_MS, safe } from "./useFlights";

type Paid = NonNullable<NonNullable<InTeam["crystal"]>["paid"]>;

export interface Income {
  /** What is in the bank, as it is seen: the coins of the crystal are not in it before they have come. */
  readonly bank: number;
  /** What the crystal has paid for yesterday; `null`: nothing, or the player had seen it before the screen was opened. */
  readonly paid: Paid | null;
  /** It is told of now. Else it will be in a moment. */
  readonly isTold: boolean;
}

/** What was shown in this tab, by its name. The server may not have heard of it: the page was loaded anew, or the line is broken. */
const SHOWN_KEY = "domino-poker-crystal-paid";

/** What the player has been shown since the bank is on the page. */
interface Shown {
  readonly name: string;
  readonly paid: Paid;
  /** The first coin is in the bank. */
  readonly isIn: boolean;
}

/**
 * The crystal has paid the bank for yesterday: before the eyes of whoever has not seen it on any device the coins fly, once, when
 * the screen has opened and the bank is looked at. The server hears of it as they set off, so a page that is closed in the
 * middle does not show it again. What is shown stays as it is, whatever the server says of it meanwhile.
 */
export function useIncome({ state, press }: Pick<PartProps<InTeam>, "state" | "press">): Income {
  const news = state.crystal?.paid;
  const name = `${meIn(state)} ${state.teamId} ${news?.day}`;
  const [before] = useState(() => readSessionStorage(SHOWN_KEY));
  const [shown, setShown] = useState<Shown | null>(null);
  const { due, untold } = newsIn(news, name === (shown?.name ?? before));

  useOnceOpen(due && name, () => {
    crystalPays(due!.income);
    writeSessionStorage(SHOWN_KEY, name);
    setShown({ name, paid: due!, isIn: firstLandsIn(safe()) === 0 });
  });
  useTelling(untold && name, () => press("seen/income", { teamId: state.teamId, day: untold!.day }));
  useFirstIn(shown?.isIn === false, () => setShown((now) => now && { ...now, isIn: true }));
  return seenNow(state.bank, due, shown);
}

interface News {
  /** Still to be shown. */
  readonly due: Paid | null;
  /** It was shown here, and the server has not heard of it. */
  readonly untold: Paid | null;
}
function newsIn(paid: Paid | null | undefined, wasShown: boolean): News {
  if (!paid || paid.isSeen) return { due: null, untold: null };
  return wasShown ? { due: null, untold: paid } : { due: paid, untold: null };
}

const without = (bank: number, { income }: Paid): number => Math.max(0, bank - income);

/** `due` is shown in a moment; `shown` was, or is on its way. */
function seenNow(bank: number, due: Paid | null, shown: Shown | null): Income {
  if (due !== null) return { bank: effectsAllowed() ? without(bank, due) : bank, paid: due, isTold: false };
  if (shown === null) return { bank, paid: null, isTold: true };
  return { bank: shown.isIn ? bank : without(bank, shown.paid), paid: shown.paid, isTold: true };
}

/** Calls `tell` once for each `name`. */
function useTelling(name: string | null, tell: () => unknown): void {
  const now = useEffectEvent(tell);
  useEffect(() => {
    if (name !== null) void now();
  }, [name]);
}

/** Calls `come` when the first of the coins on their way to the bank is there. */
function useFirstIn(isOnWay: boolean, come: () => void): void {
  const now = useEffectEvent(come);
  useEffect(() => {
    if (!isOnWay) return undefined;
    const lands = setTimeout(() => now(), firstLandsIn(safe()));
    return () => clearTimeout(lands);
  }, [isOnWay]);
}

/** Calls `show` for each `name` as soon as the screen has opened and is looked at. */
function useOnceOpen(name: string | null, show: () => void): void {
  const [opensAt] = useState(() => performance.now() + (effectsAllowed() ? OPENS_MS : 0));
  const come = useEffectEvent(show);
  useEffect(() => {
    if (name === null) return undefined;
    let isOpen = false;
    const look = (): void => {
      if (isOpen && !document.hidden) come();
    };
    const opened = setTimeout(() => {
      isOpen = true;
      look();
    }, opensAt - performance.now());
    document.addEventListener("visibilitychange", look);
    return () => {
      clearTimeout(opened);
      document.removeEventListener("visibilitychange", look);
    };
  }, [name, opensAt]);
}
