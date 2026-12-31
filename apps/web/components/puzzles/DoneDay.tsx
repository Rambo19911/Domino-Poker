"use client";

import { PUZZLE_COINS } from "@domino-poker/shared";
import { useEffect, useRef, type ReactNode } from "react";

import { analystTexts } from "../../lib/analyst/texts";
import type { Locale } from "../../lib/i18n";
import { doneColumns, onPlate, STAGES, type Stage } from "../../lib/puzzles/layout";
import { bestMove, isRight, type DayPuzzle } from "../../lib/puzzles/puzzleView";
import { useIsNarrow } from "../../lib/puzzles/useIsNarrow";
import { useLoadout } from "../../lib/store/LoadoutContext";
import { COIN_PICTURE } from "../../lib/store/shopArt";
import { formatNumber } from "../../lib/text/format";
import { calledLabel, RightSign, RisingColumn, StageFrame, StandingTile } from "./parts";

/** The day is over: the best tile of each puzzle on a column, whether it was found, and what the day has paid. */
export function DoneDay({ puzzles, locale, children }: { readonly puzzles: readonly DayPuzzle[]; readonly locale: Locale; readonly children: ReactNode }) {
  const stage = useIsNarrow() ? STAGES.tall : STAGES.wide;
  const coins = formatNumber(locale, PUZZLE_COINS);
  const words = useRef<HTMLDivElement>(null);
  // Whoever came from the last puzzle by the keyboard pressed a button that is gone.
  useEffect(() => {
    if (document.activeElement === document.body) words.current!.focus({ preventScroll: true });
  }, []);
  return (
    <div className="scenePane pzPane">
      <StageFrame stage={stage}>
        <BestTiles puzzles={puzzles} stage={stage} locale={locale} />
      </StageFrame>
      <div className="dailySide pzSide">
        <div ref={words} className="sideResult" data-prize="" role="status" tabIndex={-1}>
          <img src={COIN_PICTURE} alt="" />
          <span aria-hidden="true">+{coins}</span>
          <span className="srOnly">{analystTexts(locale)("paid", { coins })}</span>
        </div>
        {children}
      </div>
    </div>
  );
}

function BestTiles({ puzzles, stage, locale }: { readonly puzzles: readonly DayPuzzle[]; readonly stage: Stage; readonly locale: Locale }) {
  const text = analystTexts(locale);
  const look = useLoadout();
  const { shelf, done } = stage;
  const columns = doneColumns(puzzles.length, stage);
  return (
    <>
      <i className="pzLight" style={{ left: stage.w / 2, top: shelf - done.light.over, width: done.light.w }} />
      {puzzles.map(({ id, decision, answer }, nth) => {
        const column = columns[nth]!;
        const { tile, number } = bestMove(decision, answer!);
        const right = isRight(answer!);
        return (
          <span key={id}>
            <RisingColumn column={column} shelf={shelf} risesFor={0} isBest={false}>
              <RightSign isRight={right} isLarge />
            </RisingColumn>
            <StandingTile tile={tile} number={number} look={look} state="lit" at={{ x: column.x, y: shelf - onPlate(column), w: done.tile }} label={`${calledLabel(tile, number)}: ${text(right ? "wasRight" : "wasWrong")}`} />
          </span>
        );
      })}
    </>
  );
}
