"use client";

import { useEffect, useReducer, useState } from "react";
import { CLASSIC_CONFIG } from "@domino-poker/core/classic";

import { createBotThinker, type BotThinker } from "./botThinker";
import { botTurn, spStep, startSpMatch, type SpAction, type SpMatch, type SpSettings } from "./spMatch";

/** How long a bot seems to think before its tile goes down, so the player sees who played what. */
export const BOT_PAUSE_MS = 800;

/**
 * A single-player match on the screen: the step function, and time. A bot's move is
 * worked out in the bots' Worker while its pause runs, and goes down when both are
 * done; each "Pass" stays for `passPauseMs`, a round's result for `roundPauseMs`
 * (the player may go on sooner). Leaving the screen stops it all.
 */
export function useClassicSp(
  settings: SpSettings,
  makeThinker: () => BotThinker = createBotThinker
): { readonly match: SpMatch; readonly act: (action: SpAction) => void } {
  const [match, act] = useReducer(spStep, settings, startSpMatch);
  const [thinker] = useState(makeThinker);

  useEffect(() => () => thinker.dispose(), [thinker]);

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const after = (ms: number, action: SpAction) => timers.push(setTimeout(() => act(action), ms));
    let live = true;
    const request = botTurn(match);
    const { beat } = match;
    if (request !== null) {
      const paused = new Promise<void>((resolve) => timers.push(setTimeout(resolve, BOT_PAUSE_MS)));
      const thought = thinker.think({ view: request.view, level: request.level, seed: request.seed });
      void Promise.all([thought, paused]).then(([play]) => {
        if (live) act({ type: "bot", turnId: request.turnId, play });
      });
    } else if (beat.kind === "pass") {
      after(CLASSIC_CONFIG.passPauseMs, { type: "passShown" });
    } else if (beat.kind === "roundEnd" || (beat.kind === "matchEnd" && !beat.places)) {
      after(CLASSIC_CONFIG.roundPauseMs, { type: "next" });
    }
    return () => {
      live = false;
      timers.forEach(clearTimeout);
    };
  }, [match, thinker]);

  return { match, act };
}
