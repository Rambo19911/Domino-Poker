"use client";

import { tileKey } from "@domino-poker/core";
import { useEffect, useEffectEvent, useState } from "react";

import type { BotMove } from "../bot/botBridge";
import { computeMpHint } from "../mp/botView";
import type { MpHint } from "../mp/useMpHint";
import { ownTurn, type LeagueState, type LeagueView } from "./gameState";
import type { LeagueSeat } from "./useLeagueGame";

/** What the Sage said; `move` null: it could not be worked out. */
interface Advice {
  readonly at: string;
  readonly move: BotMove | null;
}

/** What the Sage can be asked about now: another turn, or another tile in view, is another question. Null: there is no tile to play. */
function questionIn(state: LeagueState): string | null {
  const view = state.table?.view;
  const turn = view?.phase === "playing" ? ownTurn(state) : null;
  return turn === null ? null : `${turn} ${view?.eyeTiles?.length ?? 0}`;
}

/** What the Sage says to this question; null: they are not asked. */
function useAdvice(view: LeagueView | undefined, question: string | null) {
  const [advice, setAdvice] = useState<Advice | null>(null);
  const said = advice?.at === question ? advice : null;
  const isAsked = question !== null && said === null;

  const ask = useEffectEvent(() => computeMpHint(view!));
  useEffect(() => {
    if (!isAsked) return undefined;
    let isOver = false;
    const hear = (move: BotMove | null): void => {
      if (!isOver) setAdvice({ at: question, move });
    };
    ask().then(hear, () => hear(null));
    return () => {
      isOver = true;
    };
  }, [isAsked, question]);

  return { isAsked, move: said?.move ?? null, askAgain: () => setAdvice(null) };
}

const isHintedIn = (view: LeagueView | undefined, question: string | null): boolean => question !== null && view?.isHinted === true;

/** A turn that has its hint is offered the answer again only where there was none, and that costs nothing. */
const isOffered = (question: string | null, isHinted: boolean, move: BotMove | null, hintsRemaining: number): boolean =>
  isHinted ? move === null : question !== null && hintsRemaining > 0;

const hintsLeft = (view: LeagueView | undefined, hintsPerRound: number): number => Math.max(0, hintsPerRound - (view?.hintsUsed ?? 0));

/**
 * The Sage at the league's table. The server counts one hint for a turn at the most and says which turn has it; the page works
 * the tile out by itself, as often as it needs to: after a reload too, and anew once Crystal Eye has opened a tile that the
 * Sage did not know.
 */
export function useLeagueHint({ state, game }: LeagueSeat, hintsPerRound: number): MpHint {
  const view = state.table?.view;
  const question = questionIn(state);
  const isHinted = isHintedIn(view, question);
  const { isAsked, move, askAgain } = useAdvice(view, isHinted ? question : null);
  const hintsRemaining = hintsLeft(view, hintsPerRound);
  const hintComputing = isAsked || state.hinting !== null;
  return {
    hintsRemaining,
    hintComputing,
    recommendedTileKey: move && tileKey(move.tile),
    recommendedDeclaredNumber: move?.declaredNumber,
    hintEnabled: !hintComputing && isOffered(question, isHinted, move, hintsRemaining),
    useHint: () => (isHinted ? askAgain() : game?.hint())
  };
}
