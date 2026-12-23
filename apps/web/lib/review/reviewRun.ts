import type { MatchReview } from "@domino-poker/shared";

import { skipReason, type ReviewOutcome } from "./reviewedMove";

/** Goes over a finished game in a worker of its own, one decision after another, and tells of each as it is done. */

/** The worker answers with a `ReviewOutcome` for every decision, in order, beginning at `from`. */
export interface ReviewAsk {
  readonly review: MatchReview;
  readonly from: number;
}

/** The part of a `Worker` that is used. */
export interface ReviewWorkerPort {
  postMessage(ask: ReviewAsk): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<ReviewOutcome>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export interface ReviewProgress {
  /** `failed`: the worker could not start or broke. `resume` tries again from the same decision. */
  readonly state: "running" | "paused" | "finished" | "failed";
  /** Of the game's first decisions, in order. */
  readonly outcomes: readonly ReviewOutcome[];
  /** Counts only the decisions that take time: the rest are told at once. */
  readonly done: number;
  readonly total: number;
}

export interface ReviewRun {
  /** Stops at once. The decision being looked at is begun again later, and comes out the same. */
  pause(): void;
  resume(): void;
  /** Stops at once and for good. Nothing more is told. */
  cancel(): void;
}

const browserWorker = (): ReviewWorkerPort => new Worker(new URL("./reviewWorker.ts", import.meta.url));

export function startReview(review: MatchReview, onProgress: (progress: ReviewProgress) => void, spawn = browserWorker): ReviewRun {
  const { decisions, seat } = review;
  const timely = decisions.map((decision) => skipReason(decision, seat) === null);
  const count = (length: number): number => timely.slice(0, length).filter(Boolean).length;
  const total = count(decisions.length);
  let outcomes: readonly ReviewOutcome[] = [];
  let state: ReviewProgress["state"] | "cancelled" = "paused";
  let worker: ReviewWorkerPort | null = null;

  resume();
  return { pause: () => stopIfRunning("paused"), resume, cancel };

  function resume(): void {
    if (state !== "paused" && state !== "failed") return;
    if (outcomes.length === decisions.length) return enter("finished");
    enter("running");
    try {
      worker = spawn();
      worker.onmessage = ({ data }) => take(data);
      worker.onerror = () => stopIfRunning("failed");
      worker.postMessage({ review, from: outcomes.length });
    } catch {
      stopIfRunning("failed");
    }
  }

  function take(outcome: ReviewOutcome): void {
    outcomes = [...outcomes, outcome];
    if (outcomes.length === decisions.length) stopIfRunning("finished");
    else enter("running");
  }

  function stopIfRunning(next: "paused" | "failed" | "finished"): void {
    if (state !== "running") return;
    close();
    enter(next);
  }

  function cancel(): void {
    close();
    state = "cancelled";
  }

  /** What the worker had already sent may still arrive, so it is no longer listened to. */
  function close(): void {
    if (worker === null) return;
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
    worker = null;
  }

  function enter(next: ReviewProgress["state"]): void {
    state = next;
    onProgress({ state: next, outcomes, done: count(outcomes.length), total });
  }
}
