"use client";

import { useCallback, useEffect, useState } from "react";

import type { TellPurse } from "../../lib/auth/usePurse";
import type { AuthStatus } from "../../lib/auth/useAuthUser";
import type { AppStrings, Locale } from "../../lib/i18n";
import { whenIdle } from "../../lib/idle";
import { useDailyPuzzles } from "../../lib/puzzles/useDailyPuzzles";
import { useSwitches } from "../../lib/switches/useSwitches";
import type { AudioSettings } from "../../lib/useAudioSettings";
import type { DailyTab } from "../daily/DailyWindow";
import { useLazyLayer } from "../useLazyLayer";

/** The stage, with the words of the Analyst and of the review in every language, is code of its own. */
const load = () => import("./PuzzlesTab");
/** The lobby has shown itself by then. */
const SETTLE_MS = 2_000;

interface Account {
  readonly status: AuthStatus;
  readonly getToken: () => string | undefined;
  readonly applyBalance: TellPurse;
  readonly refresh: () => void;
}

/**
 * The puzzles' part of the window of daily rewards; none for a guest, while they are switched off, or while the server has
 * no puzzles. `refresh`: the window is opened.
 */
export function usePuzzlesTab({ status, getToken, applyBalance, refresh: refreshAccount }: Account, own: { readonly audio: AudioSettings; readonly labels: AppStrings; readonly locale: Locale }): { readonly tabs: readonly DailyTab[]; readonly refresh: () => void } {
  const { isSettled, isOn } = useSwitches();
  const { known, refresh, answer } = useDailyPuzzles(getToken, status === "authenticated" && isSettled && isOn("puzzles"));
  const [isRulesOpen, setIsRulesOpen] = useState(false);
  const hasPuzzles = known !== null && known.day.puzzles.length > 0;
  const { code, bring } = useStageCode(hasPuzzles);

  const open = (): void => {
    bring();
    // They may have been answered on another device.
    void refresh();
  };
  if (!hasPuzzles || code === null) return { tabs: [], refresh: open };

  const { day, endsAt } = known;
  const send = async (nth: number, choice: number) => {
    const said = await answer({ day: day.day, nth, choice });
    // It may have paid all the same.
    if (said === null) refreshAccount();
    return said;
  };
  const showRules = (isOpen: boolean) => (): void => {
    own.audio.play("uiClick");
    setIsRulesOpen(isOpen);
  };
  return {
    refresh: open,
    tabs: [
      {
        id: "puzzles",
        waits: day.puzzles.some((puzzle) => puzzle.answer === null),
        body: <code.PuzzlesTab {...own} day={day.day} getToken={getToken} refresh={refresh} puzzles={day.puzzles} totals={day.totals} answer={send} onBalanceChange={applyBalance} onRules={showRules(true)} />,
        foot: <code.PuzzlesFoot locale={own.locale} endsAt={endsAt} />,
        over: isRulesOpen ? <code.PuzzleRulesDialog {...own} onClose={() => setIsRulesOpen(false)} /> : null
      }
    ]
  };
}

/** The code comes once the lobby is at rest, or as soon as the window is opened: `bring`. */
function useStageCode(isNeeded: boolean) {
  const [isNear, setIsNear] = useState(false);
  const bring = useCallback(() => setIsNear(true), []);
  const code = useLazyLayer(load, isNeeded && isNear, useCallback(() => setIsNear(false), []));
  useEffect(() => (isNeeded ? whenIdle(bring, SETTLE_MS) : undefined), [isNeeded, bring]);
  return { code, bring };
}
