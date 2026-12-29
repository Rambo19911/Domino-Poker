"use client";

import { useEffect, useEffectEvent, useState } from "react";

import { firstLandsIn } from "../effects/coinFlight";
import { effectsAllowed } from "../effects/motion";
import type { InTeam, PartProps } from "./parts";
import { crystalPays, meIn, safe } from "./useFlights";
import { useOnce } from "./useOnce";

type Paid = NonNullable<NonNullable<InTeam["crystal"]>["paid"]>;

export interface Income {
  /** What is in the bank, as it is seen: the coins of the crystal are not in it before they have come. */
  readonly bank: number;
  /** What the crystal has paid for yesterday; `null`: nothing, or the player had seen it before the screen was opened. */
  readonly paid: Paid | null;
  /** It is told of now. Else it will be in a moment. */
  readonly isTold: boolean;
}

/** What the player has been shown since the bank is on the page. */
interface Shown {
  readonly paid: Paid;
  /** The first coin is in the bank. */
  readonly isIn: boolean;
}

/**
 * The crystal has paid the bank for yesterday: before the eyes of whoever has not seen it on any device the coins fly, once, when
 * the screen has opened and the bank is looked at. What is shown stays as it is, whatever the server says of it meanwhile.
 * `isHeld`: the crystal has greater news, and they wait for it.
 */
export function useIncome({ state, press }: Pick<PartProps<InTeam>, "state" | "press">, isHeld: boolean): Income {
  const news = state.crystal?.paid ?? null;
  const [shown, setShown] = useState<Shown | null>(null);
  const { isDue } = useOnce({
    memory: "domino-poker-crystal-paid",
    name: `${meIn(state)} ${state.teamId} ${news?.day}`,
    isNew: news?.isSeen === false,
    isHeld,
    show: () => {
      crystalPays(news!.income);
      setShown({ paid: news!, isIn: firstLandsIn(safe()) === 0 });
    },
    tell: () => press("seen/income", { teamId: state.teamId, day: news!.day })
  });
  useFirstIn(shown?.isIn === false, () => setShown((now) => now && { ...now, isIn: true }));
  return seenNow(state.bank, isDue ? news : null, shown);
}

const without = (bank: number, { income }: Paid): number => Math.max(0, bank - income);

/** `due` is shown in a moment; `shown` was, or is on its way. */
function seenNow(bank: number, due: Paid | null, shown: Shown | null): Income {
  if (due !== null) return { bank: effectsAllowed() ? without(bank, due) : bank, paid: due, isTold: false };
  if (shown === null) return { bank, paid: null, isTold: true };
  return { bank: shown.isIn ? bank : without(bank, shown.paid), paid: shown.paid, isTold: true };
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
