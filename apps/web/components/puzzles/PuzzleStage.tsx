"use client";

import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from "react";

import { analystTexts, type AnalystTexts } from "../../lib/analyst/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import { STAGES } from "../../lib/puzzles/layout";
import { isRight, reasonsOf, trickOf, type AskedPuzzle, type TrickNow } from "../../lib/puzzles/puzzleView";
import { useIsNarrow } from "../../lib/puzzles/useIsNarrow";
import { usePhase } from "../../lib/puzzles/usePhase";
import { shopTexts } from "../../lib/store/texts";
import { Sentence } from "../review/parts";
import { Button } from "../ui/Button";
import { StageScene } from "./StageScene";

interface PuzzleStageProps {
  readonly puzzle: AskedPuzzle;
  readonly labels: AppStrings;
  readonly locale: Locale;
  /** Asks the server. The answer comes as `puzzle.answer`; over without one, the player can choose again. */
  readonly onChoose: (choice: number) => Promise<void>;
  readonly onNext: () => void;
  /** There is no other puzzle after it. */
  readonly isLast?: boolean;
  /** The player came to it from another part of the window, and not to the window. */
  readonly isLedTo?: boolean;
  /** Under the words. `isTold`: the answer is seen, not only known. */
  readonly children?: (isTold: boolean) => ReactNode;
}

/** One puzzle in the window of daily rewards: the scene, and the column of words. */
export function PuzzleStage(props: PuzzleStageProps) {
  const { id } = props.puzzle;
  const [first] = useState(id);
  return <OnePuzzle key={id} isNext={props.isLedTo === true || id !== first} {...props} />;
}

function OnePuzzle({ puzzle, labels, locale, onChoose, onNext, isLast = false, children, isNext }: PuzzleStageProps & { readonly isNext: boolean }) {
  const { decision, answer } = puzzle;
  const [chosen, setChosen] = useState<number | null>(null);
  const phase = usePhase(chosen !== null, answer !== null);
  const isTold = phase === "told" && answer !== null;
  const stage = useIsNarrow() ? STAGES.tall : STAGES.wide;
  const pane = useRef<HTMLDivElement>(null);
  useKeyboardPlace(pane, isNext, isTold);
  const reason = useId();

  const text = analystTexts(locale);
  const trick = trickOf(decision);
  const names = ["", text("left"), text("opposite"), text("right")];
  const choose = (choice: number): void => {
    setChosen(choice);
    void onChoose(choice).finally(() => setChosen(null));
  };
  return (
    <div ref={pane} className="scenePane pzPane">
      <StageScene puzzle={puzzle} phase={phase} stage={stage} places={trick.places} names={names} chosen={chosen} onChoose={choose} labels={labels} locale={locale} text={text} />
      <div className="dailySide pzSide">
        <Head answer={isTold ? answer : null} text={text} locale={locale} />
        {isTold ? (
          <p id={reason} className="pzReason">
            {reasonsOf(decision, answer, names, locale).map((words, nth) => (
              <span key={nth}>
                <Sentence words={words} locale={locale} />{" "}
              </span>
            ))}
          </p>
        ) : (
          <Facts trick={trick} labels={labels} text={text} />
        )}
        {children?.(isTold)}
        {isTold ? (
          <Button className="dailyMainButton" aria-describedby={reason} onClick={onNext}>
            {isLast ? labels.continueGame : text("next")}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** The question, and once it is told whether the answer was right. */
function Head({ answer, text, locale }: { readonly answer: AskedPuzzle["answer"]; readonly text: AnalystTexts; readonly locale: Locale }) {
  const right = answer !== null && isRight(answer);
  return (
    <div className="sideResult" data-right={right || undefined} role="status">
      {answer === null ? text("question") : right ? shopTexts(locale)("reviewBest") : text("better")}
    </div>
  );
}

/** What the player has to know of the table before they choose. */
function Facts({ trick: { asked, own }, labels, text }: { readonly trick: TrickNow; readonly labels: AppStrings; readonly text: AnalystTexts }) {
  const facts = [
    [labels.required, asked === null ? text("youLead") : asked === "trump" ? labels.trump : asked],
    [text("yourBid"), own.bid],
    [text("youHave"), own.taken]
  ] as const;
  return (
    <dl className="pzFacts">
      {facts.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Whoever chose with the keyboard is led on: from the tile to the way to the next puzzle, and from there to its first tile. */
function useKeyboardPlace(pane: RefObject<HTMLDivElement | null>, isNext: boolean, isTold: boolean): void {
  useEffect(() => {
    if (isNext && document.activeElement === document.body) pane.current!.querySelector<HTMLElement>('.pzBody[aria-disabled="false"]')!.focus({ preventScroll: true });
  }, [pane, isNext]);
  useEffect(() => {
    if (isTold && document.activeElement?.closest(".pzScene") != null) pane.current!.querySelector<HTMLElement>(".dailyMainButton")!.focus({ preventScroll: true });
  }, [pane, isTold]);
}
