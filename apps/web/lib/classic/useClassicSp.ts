"use client";

import type { MatchState } from "@domino-poker/core/classic";
import { pauseAfterStrike } from "@domino-poker/shared";
import { useEffect, useReducer, useState } from "react";

import { createBotThinker, type BotThinker } from "./botThinker";
import { botTurn, pauseOf, spStep, startSpMatch, type FivesSettings, type SpAction, type SpMatch, type SpSettings } from "./spMatch";

/** How long a bot seems to think before its tile goes down, so the player sees who played what. */
export const BOT_PAUSE_MS = 800;

/** The pause of the bot to move: longer where the player is still to see the tile that Lightning turned up. */
export const botPause = ({ sinceStrikeMs }: Pick<SpMatch, "sinceStrikeMs">): number => pauseAfterStrike(BOT_PAUSE_MS, sinceStrikeMs);

/** A match on the screen, and the way to say what the player does. */
interface SpGame<Match> {
  readonly match: Match;
  readonly act: (action: SpAction) => void;
}

/**
 * A single-player match on the screen: the step function, and time. A bot's move is
 * worked out in the bots' Worker while its pause runs, and goes down when both are
 * done; each "Pass" stays for `passPauseMs`, a round's result for `roundPauseMs`
 * (the player may go on sooner). Leaving the screen stops it all. `onOver` is told
 * the match's plays as its last tile goes down, before any result is shown; it has
 * to stay the same function, or it is told again.
 */
export function useClassicSp(settings: SpSettings, onOver: (plays: string) => void, makeThinker?: () => BotThinker): SpGame<SpMatch>;
export function useClassicSp(settings: SpSettings | FivesSettings, onOver: (plays: string) => void, makeThinker?: () => BotThinker): SpGame<SpMatch<MatchState>>;
export function useClassicSp(settings: SpSettings | FivesSettings, onOver: (plays: string) => void, makeThinker: () => BotThinker = createBotThinker): SpGame<SpMatch<MatchState>> {
  const [match, act] = useReducer(spStep<MatchState>, settings, startSpMatch);
  const [thinker] = useState(makeThinker);

  useEffect(() => () => thinker.dispose(), [thinker]);

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const request = botTurn(match);
    const pause = pauseOf(match);
    if (request !== null) {
      // The move goes down when both the pause and the thinking are done; leaving clears
      // the pause, so a move worked out after that is never played.
      const paused = new Promise<void>((resolve) => timers.push(setTimeout(resolve, botPause(match))));
      const thought = thinker.think({ view: request.view, level: request.level, seed: request.seed });
      void Promise.all([thought, paused]).then(([play]) => act({ type: "bot", turnId: request.turnId, play }));
    } else if (pause !== null) {
      timers.push(setTimeout(() => act(pause.action), pause.ms));
    }
    return () => timers.forEach(clearTimeout);
  }, [match, thinker]);

  const record = match.game.phase.kind === "matchOver" ? match.plays : undefined;
  useEffect(() => {
    if (record !== undefined) onOver(record);
  }, [record, onOver]);

  return { match, act };
}
