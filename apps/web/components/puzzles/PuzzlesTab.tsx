"use client";

import { PUZZLE_COINS, PUZZLE_CONFIG, type PuzzleTotals } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import { analystTexts } from "../../lib/analyst/texts";
import type { TellPurse } from "../../lib/auth/usePurse";
import type { AppStrings, Locale } from "../../lib/i18n";
import type { PuzzleAnswered } from "../../lib/puzzles/puzzlesApi";
import { isRight, type DayPuzzle } from "../../lib/puzzles/puzzleView";
import { useAnswering } from "../../lib/puzzles/useAnswering";
import { usePractice, type Practice } from "../../lib/puzzles/usePractice";
import { COIN_PICTURE } from "../../lib/store/shopArt";
import { countdownClock, formatInstant, formatNumber } from "../../lib/text/format";
import { intlLocale } from "../../lib/text/translate";
import type { AudioSettings } from "../../lib/useAudioSettings";
import { Countdown } from "../Countdown";
import { RulesFrame } from "../RulesDialog";
import { Button } from "../ui/Button";
import { DoneDay } from "./DoneDay";
import { RightSign, Trouble } from "./parts";
import { Practising } from "./Practising";
import { PuzzleStage } from "./PuzzleStage";

interface Own {
  readonly audio: AudioSettings;
  readonly labels: AppStrings;
  readonly locale: Locale;
}

interface DayProps extends Own {
  readonly puzzles: readonly DayPuzzle[];
  readonly totals: PuzzleTotals;
  /** Asks the server; `nth`: 1 for the first. `null`: it did not answer. */
  readonly answer: (nth: number, choice: number) => Promise<PuzzleAnswered | null>;
  readonly onBalanceChange: TellPurse;
  readonly onRules: () => void;
}

/** The puzzles in the window of daily rewards: those of the day, and for whoever has answered them practice. A new day waits until the puzzle on the stage is answered. */
export function PuzzlesTab({ day, getToken, refresh, ...own }: DayProps & {
  readonly day: string;
  readonly getToken: () => string | undefined;
  readonly refresh: () => Promise<void>;
}) {
  const practice = usePractice(getToken, refresh);
  if (practice.puzzle === null) return <Day key={day} {...own} practice={practice} />;
  return <Practising {...own} practice={practice} puzzle={practice.puzzle} isDayOpen={own.puzzles.some(({ answer }) => answer === null)} />;
}

/** The three of a day, and then what has become of them. */
function Day({ audio, labels, locale, puzzles, totals, answer, onBalanceChange, onRules, practice }: DayProps & { readonly practice: Practice }) {
  const next = puzzles.findIndex((puzzle) => puzzle.answer === null);
  const { at, before, hold, letGo } = useHeld(next, totals);
  const { sent, hasFailed, choose, onTold } = useAnswering(answer, onBalanceChange);
  const line = { count: puzzles.length, locale, onRules };
  const puzzle = puzzles[at];
  if (puzzle === undefined) {
    return (
      <DoneDay puzzles={puzzles} locale={locale}>
        <DayLine {...line} results={resultsOf(puzzles)} />
        <Counts totals={totals} locale={locale} />
        {practice.hasFailed ? <Trouble what="loadFailed" locale={locale} /> : null}
        <div className="pzPractice">
          <Button
            className="dailyMainButton"
            onClick={() => {
              audio.play("uiClick");
              void practice.next();
            }}
          >
            {analystTexts(locale)("practice")}
          </Button>
          <p>{analystTexts(locale)("practiceNoCoins")}</p>
        </div>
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
        hold();
        return choose(at + 1, choice);
      }}
      onNext={() => {
        audio.play("uiClick");
        letGo();
      }}
      isLast={next === -1}
    >
      {(isTold) => {
        const results = resultsOf(puzzles.filter((_, nth) => isTold || nth !== at));
        return (
          <>
            {isTold ? <FoundBy answer={puzzle.answer} locale={locale} /> : null}
            <DayLine {...line} results={results} />
            <Counts totals={isTold ? totals : before} locale={locale} />
            {results.length === puzzles.length ? <p className="pzPaid">{analystTexts(locale)("paid", { coins: formatNumber(locale, PUZZLE_COINS) })}</p> : null}
            <Note puzzle={puzzle} sent={isTold ? sent : null} hasFailed={hasFailed} locale={locale} />
            {isTold ? <Told onTold={onTold} /> : null}
          </>
        );
      }}
    </PuzzleStage>
  );
}

/** The puzzle that was chosen in here stays until the player goes on. `at`: which one is on the stage; `before`: what counted before it was answered. */
function useHeld(next: number, totals: PuzzleTotals) {
  const [held, setHeld] = useState<{ readonly at: number; readonly before: PuzzleTotals } | null>(null);
  const { at, before } = held ?? { at: next, before: totals };
  return { at, before, hold: () => setHeld({ at, before: totals }), letGo: () => setHeld(null) };
}

const resultsOf = (puzzles: readonly DayPuzzle[]): readonly boolean[] => puzzles.flatMap(({ answer }) => (answer === null ? [] : [isRight(answer)]));

/** How many found the best move. While the player is the only one who has answered, there is nothing to say. */
function FoundBy({ answer, locale }: { readonly answer: DayPuzzle["answer"]; readonly locale: Locale }) {
  if (answer === null || answer.found.answered <= 1) return null;
  const { answered, right } = answer.found;
  const share = new Intl.NumberFormat(intlLocale(locale), { style: "percent" }).format(right / answered);
  return <p className="pzFound">{analystTexts(locale)("foundIt", { share })}</p>;
}

/** What the player has got right on all days, and the best run of them. Of a run that has ended nothing is said. */
function Counts({ totals: { answered, right, bestRun }, locale }: { readonly totals: PuzzleTotals; readonly locale: Locale }) {
  const text = analystTexts(locale);
  if (answered === 0) return null;
  return (
    <div className="pzCounts">
      <p>{text("rightOf", { right: formatNumber(locale, right), all: formatNumber(locale, answered) })}</p>
      {bestRun > 0 ? <p>{text("bestRun", { count: bestRun })}</p> : null}
    </div>
  );
}

/** The answer is seen on the stage. */
function Told({ onTold }: { readonly onTold: () => void }) {
  useEffect(onTold, [onTold]);
  return null;
}

/** What went otherwise than the player meant. `sent`: what they chose here, once the answer is seen. */
function Note({ puzzle: { answer }, sent, hasFailed, locale }: { readonly puzzle: DayPuzzle; readonly sent: number | null; readonly hasFailed: boolean; readonly locale: Locale }) {
  const text = analystTexts(locale);
  if (answer === null) return hasFailed ? <Trouble what="failed" locale={locale} /> : null;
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
        <p>{text("rulesTitle", { right: formatNumber(locale, PUZZLE_CONFIG.titleAt) })}</p>
      </section>
    </RulesFrame>
  );
}
