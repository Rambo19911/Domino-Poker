"use client";

import { analystTexts } from "../../lib/analyst/texts";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { AskedPuzzle } from "../../lib/puzzles/puzzleView";
import type { Practice } from "../../lib/puzzles/usePractice";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Button } from "../ui/Button";
import { Trouble } from "./parts";
import { PuzzleStage } from "./PuzzleStage";

interface PractisingProps {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
  readonly practice: Practice;
  readonly puzzle: AskedPuzzle;
  /** The day has something to answer again. */
  readonly isDayOpen: boolean;
}

/** One after the other, without the day's marks, and nothing is counted. */
export function Practising({ audio, labels, locale, practice, puzzle, isDayOpen }: PractisingProps) {
  const text = analystTexts(locale);
  const onPress = (act: () => unknown) => (): void => {
    audio.play("uiClick");
    void act();
  };
  return (
    <PuzzleStage puzzle={puzzle} labels={labels} locale={locale} onChoose={(choice) => (audio.play("uiClick"), practice.choose(choice))} onNext={onPress(isDayOpen ? practice.leave : practice.next)} isLast={isDayOpen} isLedTo>
      {() => (
        <>
          <div className="pzDay">
            <p>
              <b>{text("practice")}</b> <span>{text("practiceNoCoins")}</span>
            </p>
            <Button variant="text" onClick={onPress(practice.leave)}>
              {text("back")}
            </Button>
          </div>
          {practice.hasFailed ? <Trouble what={puzzle.answer === null ? "failed" : "loadFailed"} locale={locale} /> : null}
        </>
      )}
    </PuzzleStage>
  );
}
