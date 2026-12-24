import type { MatchReview } from "@domino-poker/shared";
import { useCallback, useEffect, useRef, useState } from "react";

import type { Findings } from "./gameAnalysis";
import { keepAnalysis, keptAnalysis } from "./keptAnalyses";
import { startReview, workersFor, type ReviewProgress, type ReviewRun } from "./reviewRun";

/** What had been found in a game whose window was closed before the end, for as long as the page is open. */
const begunGames = new Map<string, Findings>();

/** From this many rounds on a phone the player is asked before it begins. */
const LONG_GAME = 20;
const PHONE = "(max-width: 480px), (max-height: 480px)";
/** How long it goes on while nobody sees the page. */
const UNSEEN_MS = 30_000;

export interface UseReviewRun {
  /** `null`: the player has yet to say that it may begin. */
  readonly progress: ReviewProgress | null;
  readonly start: () => void;
  readonly pause: () => void;
  readonly resume: () => void;
}

/** The analysis of one game, begun by itself and stopped with the component that shows it. */
export function useReviewRun(review: MatchReview): UseReviewRun {
  const [progress, setProgress] = useState<ReviewProgress | null>(() => finishedProgress(keptAnalysis(review.matchId)));
  const [mayBegin, setMayBegin] = useState(() => review.rounds < LONG_GAME || !isPhone());
  const run = useRef<ReviewRun | null>(null);

  useEffect(() => {
    if (!mayBegin || keptAnalysis(review.matchId) !== null) return undefined;
    const tell = (now: ReviewProgress): void => {
      begunGames.set(review.matchId, now.findings);
      if (now.state === "finished") keepAnalysis(review.matchId, now.findings);
      setProgress(now);
    };
    const begun = startReview(review, tell, { workers: workersFor(navigator.hardwareConcurrency, isPhone()), known: begunGames.get(review.matchId) });
    run.current = begun;
    return () => begun.cancel();
  }, [review, mayBegin]);

  const isRunning = progress?.state === "running";
  usePauseUnseen(isRunning, run);

  return {
    progress,
    start: useCallback(() => setMayBegin(true), []),
    pause: useCallback(() => run.current?.pause(), []),
    resume: useCallback(() => run.current?.resume(), [])
  };
}

const isPhone = (): boolean => window.matchMedia(PHONE).matches;

const finishedProgress = (findings: Findings | null): ReviewProgress | null => findings && { state: "finished", findings, isUsable: true, found: 0, done: 0, total: 0 };

/** Pauses what runs on a page that nobody has seen for a while, and goes on once it is seen. What the player paused stays paused. */
function usePauseUnseen(isRunning: boolean, run: { readonly current: ReviewRun | null }): void {
  const pausedHere = useRef(false);
  useEffect(() => {
    let timer: number | undefined;
    const look = (): void => {
      window.clearTimeout(timer);
      if (document.hidden && isRunning) {
        timer = window.setTimeout(() => {
          pausedHere.current = true;
          run.current?.pause();
        }, UNSEEN_MS);
      } else if (!document.hidden && pausedHere.current) {
        pausedHere.current = false;
        run.current?.resume();
      }
    };
    look();
    document.addEventListener("visibilitychange", look);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", look);
    };
  }, [isRunning, run]);
}
