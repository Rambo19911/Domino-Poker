"use client";

import { PUZZLE_COINS, PUZZLE_CONFIG } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import { analystTexts } from "../../lib/analyst/texts";
import type { TellPurse } from "../../lib/auth/usePurse";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { PuzzleAnswered } from "../../lib/puzzles/puzzlesApi";
import { isRight, type DayPuzzle } from "../../lib/puzzles/puzzleView";
import { useAnswering } from "../../lib/puzzles/useAnswering";
import { COIN_PICTURE } from "../../lib/store/shopArt";
import { countdownClock, formatInstant, formatNumber } from "../../lib/text/format";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Countdown } from "../Countdown";
import { RulesFrame } from "../RulesDialog";
import { DoneDay } from "./DoneDay";
import { RightSign } from "./parts";
import { PuzzleStage } from "./PuzzleStage";

interface Own {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
}

/** The three puzzles of a day in the window of daily rewards: one after the other, and then what has become of them. */
export function PuzzlesTab({ audio, labels, locale, puzzles, answer, onBalanceChange, onRules }: Own & {
  readonly puzzles: readonly DayPuzzle[];
  /** Asks the server; `nth`: 1 for the first. `null`: it did not answer. */
  readonly answer: (nth: number, choice: number) => Promise<PuzzleAnswered | null>;
  readonly onBalanceChange: TellPurse;
  readonly onRules: () => void;
}) {
  const next = puzzles.findIndex((puzzle) => puzzle.answer === null);
  /** The one that was chosen in here: it stays until the player goes on. */
  const [held, setHeld] = useState<number | null>(null);
  const at = held ?? next;
  const { sent, hasFailed, choose, onTold } = useAnswering(answer, onBalanceChange);
  const line = { count: puzzles.length, locale, onRules };
  const puzzle = puzzles[at];
  if (puzzle === undefined) {
    return (
      <DoneDay puzzles={puzzles} locale={locale}>
        <DayLine {...line} results={resultsOf(puzzles)} />
      </DoneDay>
    );
  }
  return (
    <PuzzleStage
      puzzle={puzzle}
      labels={labels}
      locale={locale}
      onChoose={(choice) => {
        audio.play("uiClick");
        setHeld(at);
        return choose(at + 1, choice);
      }}
      onNext={() => {
        audio.play("uiClick");
        setHeld(null);
      }}
      isLast={next === -1}
    >
      {(isTold) => {
        const results = resultsOf(puzzles.filter((_, nth) => isTold || nth !== at));
        return (
          <>
            <DayLine {...line} results={results} />
            {results.length === puzzles.length ? <p className="pzPaid">{analystTexts(locale)("paid", { coins: formatNumber(locale, PUZZLE_COINS) })}</p> : null}
            <Note puzzle={puzzle} sent={isTold ? sent : null} hasFailed={hasFailed} locale={locale} />
            {isTold ? <Told onTold={onTold} /> : null}
          </>
        );
      }}
    </PuzzleStage>
  );
}

const resultsOf = (puzzles: readonly DayPuzzle[]): readonly boolean[] => puzzles.flatMap(({ answer }) => (answer === null ? [] : [isRight(answer)]));

/** The answer is seen on the stage. */
function Told({ onTold }: { readonly onTold: () => void }) {
  useEffect(onTold, [onTold]);
  return null;
}

/** What went otherwise than the player meant. `sent`: what they chose here, once the answer is seen. */
function Note({ puzzle: { answer }, sent, hasFailed, locale }: { readonly puzzle: DayPuzzle; readonly sent: number | null; readonly hasFailed: boolean; readonly locale: Locale }) {
  const text = analystTexts(locale);
  if (answer === null) return hasFailed ? <p className="pzNote" role="alert">{text("failed")}</p> : null;
  return sent !== null && sent !== answer.choice ? <p className="pzNote">{text("alreadyAnswered")}</p> : null;
}

/** The day's marks, what all of them bring until that is paid, and the way to the rules. */
function DayLine({ results, count, locale, onRules }: { readonly results: readonly boolean[]; readonly count: number; readonly locale: Locale; readonly onRules: () => void }) {
  const text = analystTexts(locale);
  const coins = formatNumber(locale, PUZZLE_COINS);
  const said = [text("answered", { done: results.length, count }), results.map((right) => text(right ? "wasRight" : "wasWrong")).join(", ")].filter(Boolean).join(": ");
  return (
    <div className="pzDay">
      <span className="spinMarks" role="img" aria-label={said}>
        {Array.from({ length: count }, (_none, nth) => (
          <span key={nth} data-state={nth < results.length ? "told" : undefined}>{nth < results.length ? <RightSign isRight={results[nth]!} /> : null}</span>
        ))}
      </span>
      {results.length === count ? null : (
        <span className="pzPay" role="img" aria-label={text("forAll", { coins })}>
          <img src={COIN_PICTURE} alt="" />
          {coins}
        </span>
      )}
      <button className="dailyInfoButton" type="button" aria-label={text("rules")} onClick={onRules}>
        ?
      </button>
    </div>
  );
}

const deviceClock = (): number => Date.now();

/** The window's last line: when the next three come. */
export function PuzzlesFoot({ locale, endsAt }: { readonly locale: Locale; readonly endsAt: number }) {
  return (
    <Countdown until={endsAt} now={deviceClock}>
      {(parts) => analystTexts(locale)("newIn", { time: countdownClock(parts) })}
    </Countdown>
  );
}

/** A day begins at this hour of UTC. */
const MIDNIGHT = 0;

export function PuzzleRulesDialog({ audio, labels, locale, onClose }: Own & { readonly onClose: () => void }) {
  const text = analystTexts(locale);
  return (
    <RulesFrame audio={audio} labels={labels} title={text("rules")} onClose={onClose}>
      <section className="rulesSection">
        <p>{text("rulesPuzzles", { clock: formatInstant(locale, MIDNIGHT, "time", "UTC"), count: PUZZLE_CONFIG.aDay, coins: formatNumber(locale, PUZZLE_COINS) })}</p>
        <p>{text("rulesBest")}</p>
      </section>
    </RulesFrame>
  );
}
