"use client";

import type { MatchReview } from "@domino-poker/shared";
import { useLayoutEffect, useMemo, useRef, useState } from "react";

import { seatLabel } from "../../lib/mp/seatLabel";
import { analyseGame, type Choice, type Findings } from "../../lib/review/gameAnalysis";
import { verdictOf } from "../../lib/review/gameView";
import { habitsOf } from "../../lib/review/habits";
import { Overview, settledOf, type HabitsFound } from "./Overview";
import type { Texts } from "./parts";
import { RoundReview } from "./RoundReview";

interface GameReviewProps extends Texts {
  readonly review: MatchReview;
  readonly findings: Findings;
  /** The numbers will not change any more. */
  readonly isOver: boolean;
  /** What was found in the player's other games. */
  readonly earlier: readonly Findings[];
  /** The item whose picture says the verdict. */
  readonly analyst: string;
}

/** What was found in a game: all of it, or one round. */
export function GameReview({ review, findings, isOver, earlier, analyst, ...texts }: GameReviewProps) {
  const { text, labels } = texts;
  const body = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<{ readonly round: number; readonly at: Choice | null } | null>(null);
  /** What the round was opened with, by its `data-opens`: the focus goes back there. */
  const openedBy = useRef<string | null>(null);

  const analysis = useMemo(() => analyseGame(review, findings), [review, findings]);
  const verdict = useMemo(() => verdictOf(review, analysis), [review, analysis]);
  const settled = useHeld(settledOf(verdict), isOver);
  const found = useMemo(() => habitsFound(findings, earlier), [findings, earlier]);
  const names = useMemo(() => review.names.map((name, seat) => (seat === review.seat ? text("reviewYou") : seatLabel(name ?? undefined, true, seat, labels))), [review, text, labels]);

  useLayoutEffect(() => {
    const element = body.current!;
    if (open === null && openedBy.current === null) return;
    if (open === null) return element.querySelector<HTMLElement>(`[data-opens="${openedBy.current}"]`)?.focus();
    element.scrollTop = 0;
    // From one round to the next the button that was pressed keeps the focus.
    if (!element.contains(document.activeElement)) element.querySelector<HTMLElement>("[data-round-title]")!.focus({ preventScroll: true });
  }, [open]);

  const at = open === null ? -1 : analysis.rounds.findIndex(({ round }) => round === open.round);
  const step = (to: number): (() => void) | null => {
    const next = analysis.rounds[to];
    return next === undefined ? null : () => setOpen({ round: next.round, at: null });
  };
  return (
    <div className="reviewBody" ref={body}>
      {open === null ? (
        <Overview
          review={review}
          analysis={analysis}
          verdict={verdict}
          settled={settled}
          found={found}
          names={names}
          analyst={analyst}
          onOpen={(round, choice) => {
            openedBy.current = choice === null ? String(round) : "worst";
            setOpen({ round, at: choice });
          }}
          {...texts}
        />
      ) : (
        <RoundReview review={review} round={analysis.rounds[at]!} names={names} at={open.at} onBack={() => setOpen(null)} onStep={{ previous: step(at - 1), next: step(at + 1) }} {...texts} />
      )}
    </div>
  );
}

const MOST_HABITS = 3;

/** What repeats over the last games, if more than this one was looked at; else in this one. */
function habitsFound(findings: Findings, earlier: readonly Findings[]): HabitsFound {
  const games = [findings, ...earlier];
  return { habits: habitsOf(games).slice(0, MOST_HABITS), games: games.length };
}

/** `value` as it was when `phase` began. */
function useHeld<T>(value: T, phase: boolean): T {
  const [held, setHeld] = useState({ value, phase });
  if (held.phase === phase) return held.value;
  setHeld({ value, phase });
  return value;
}
