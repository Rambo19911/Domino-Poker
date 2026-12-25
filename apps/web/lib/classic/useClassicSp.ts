"use client";

import { CLASSIC_CONFIG, fives, type MatchState } from "@domino-poker/core/classic";
import { pauseAfterStrike } from "@domino-poker/shared";
import { useCallback, useEffect, useReducer, useRef, useState } from "react";

import { createBotThinker, type BotThinker } from "./botThinker";
import { POINTS_SHOWN_MS } from "./scene";
import { botTurn, pauseOf, spStep, startSpMatch, type FivesSettings, type SpAction, type SpMatch, type SpSettings } from "./spMatch";

/** How long a bot seems to think before its tile goes down, so the player sees who played what. */
export const BOT_PAUSE_MS = 800;

/** The pause of the bot to move: longer where the player is still to see the points of the newest tile, or the tile that Lightning turned up. */
export const botPause = ({ game, sinceStrikeMs }: Pick<SpMatch<MatchState>, "game" | "sinceStrikeMs">): number => pauseAfterStrike(Math.max(BOT_PAUSE_MS, pointsLeftMs(game)), sinceStrikeMs);

/** How much longer the points of the newest tile are shown, if it was on the table as it was played: the passes after it have taken their time. */
function pointsLeftMs(game: MatchState): number {
  return game.phase.kind === "playing" && hasScored(game) ? POINTS_SHOWN_MS - game.phase.passesInRow * CLASSIC_CONFIG.passPauseMs : 0;
}

/** The newest tile made points by the ends of All Fives. */
const hasScored = ({ rules, phase }: MatchState): boolean => rules === "fives" && phase.kind === "playing" && fives.playPoints(fives.sumOf(phase.laid)) > 0;

/** `downAt`: when the newest tile hit the table. One still in the air (null) shows its points for their whole time from now on at the least. */
const pointsSeenInMs = (game: MatchState, downAt: number | null): number => (hasScored(game) ? POINTS_SHOWN_MS - (downAt === null ? 0 : performance.now() - downAt) : 0);

/** A match on the screen, and the way to say what the player does. */
interface SpGame<Match> {
  readonly match: Match;
  readonly act: (action: SpAction) => void;
  /** The table tells whether every tile played has hit it: the points of a slammed one are seen from then on. */
  readonly onDown: (down: boolean) => void;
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
  /** When the newest tile hit the table; null while it is in the air. A table that tells nothing has them down at once. */
  const downAt = useRef<number | null>(-Infinity);
  const onDown = useCallback((down: boolean) => void (downAt.current = down ? performance.now() : null), []);

  useEffect(() => () => thinker.dispose(), [thinker]);

  useEffect(() => {
    const timers: ReturnType<typeof setTimeout>[] = [];
    const request = botTurn(match);
    const pause = pauseOf(match);
    if (request !== null) {
      // The move goes down when both the pause and the thinking are done; leaving clears
      // the pause, so a move worked out after that is never played.
      const paused = new Promise<void>((resolve) => {
        const go = (): void => {
          const left = pointsSeenInMs(match.game, downAt.current);
          if (left > 0) timers.push(setTimeout(go, left));
          else resolve();
        };
        timers.push(setTimeout(go, botPause(match)));
      });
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

  return { match, act, onDown };
}
