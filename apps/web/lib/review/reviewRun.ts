import type { MatchReview } from "@domino-poker/shared";

import { choicesOf, type BidAnalysis, type Choice, type Depth, type Findings, type MoveAnalysis } from "./gameAnalysis";

/**
 * Goes over a finished game in several workers at once: a quick look at every choice first, then a deep
 * one at each, those that seem to have cost the most before the others. Which worker looks at what, and
 * when, changes nothing in what is found.
 */

export type ReviewTask = Choice & { readonly depth: Depth };
/** A worker is given the game once, and then one task after another. */
export type ReviewAsk = { readonly review: MatchReview } | ReviewTask;
export type ReviewAnswer = { readonly kind: "bid"; readonly found: BidAnalysis } | { readonly kind: "move"; readonly found: MoveAnalysis };

/** The part of a `Worker` that is used. */
export interface ReviewWorkerPort {
  postMessage(ask: ReviewAsk): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<ReviewAnswer>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export interface ReviewProgress {
  /** `failed`: a worker could not start or broke. `resume` goes on from what was found by then. */
  readonly state: "running" | "paused" | "finished" | "failed";
  /** A deep look takes the place of the quick one at the same choice. */
  readonly findings: Findings;
  /** Every choice has had its first look at least: there is a verdict to show, though it may still change a little. */
  readonly isUsable: boolean;
  /** Choices looked at at all, and those looked at deeply, of all there are. */
  readonly found: number;
  readonly done: number;
  readonly total: number;
}

export interface ReviewRun {
  /** Stops at once. What was being looked at is begun again later, and comes out the same. */
  pause(): void;
  resume(): void;
  /** Stops at once and for good. Nothing more is told. */
  cancel(): void;
}

const MOST_WORKERS = 6;
const MOST_ON_PHONE = 2;

/** Leaves the page, and whatever else the player does, two processors. */
export function workersFor(cores: number | undefined, isPhone: boolean): number {
  return Math.max(1, Math.min((cores ?? 4) - 2, isPhone ? MOST_ON_PHONE : MOST_WORKERS));
}

export interface ReviewRunOptions {
  readonly workers: number;
  /** What an earlier run had found in the same game. */
  readonly known?: Findings | undefined;
  readonly spawn?: () => ReviewWorkerPort;
}

const browserWorker = (): ReviewWorkerPort => new Worker(new URL("./reviewWorker.ts", import.meta.url));
const keyOf = (choice: Choice): string => (choice.kind === "bid" ? `bid:${choice.round}` : `move:${choice.index}`);

export function startReview(review: MatchReview, onProgress: (progress: ReviewProgress) => void, { workers, known, spawn = browserWorker }: ReviewRunOptions): ReviewRun {
  const choices = choicesOf(review);
  const bids = new Map((known?.bids ?? []).map((one) => [one.round, one]));
  const moves = new Map((known?.moves ?? []).map((one) => [one.index, one]));
  /** What each worker is at. */
  const busy = new Map<ReviewWorkerPort, string>();
  const idle = new Set<ReviewWorkerPort>();
  let state: ReviewProgress["state"] | "cancelled" = "paused";

  resume();
  return { pause: () => stopIfRunning("paused"), resume, cancel };

  function resume(): void {
    if (state !== "paused" && state !== "failed") return;
    if (next() === undefined) return enter("finished");
    enter("running");
    try {
      for (let nth = 0; nth < workers; nth += 1) {
        const worker = spawn();
        idle.add(worker);
        worker.onmessage = ({ data }) => take(worker, data);
        worker.onerror = () => stopIfRunning("failed");
        worker.postMessage({ review });
      }
      handOut();
    } catch {
      stopIfRunning("failed");
    }
  }

  function handOut(): void {
    for (const worker of idle) {
      const task = next();
      if (task === undefined) return;
      idle.delete(worker);
      busy.set(worker, keyOf(task));
      worker.postMessage(task);
    }
  }

  function foundOf(choice: Choice): BidAnalysis | MoveAnalysis | undefined {
    return choice.kind === "bid" ? bids.get(choice.round) : moves.get(choice.index);
  }

  /** The first choice nobody has looked at; after those, the one that seems to have cost the most. */
  function next(): ReviewTask | undefined {
    const taken = new Set(busy.values());
    const open = choices.filter((choice) => foundOf(choice)?.depth !== "deep" && !taken.has(keyOf(choice)));
    const unseen = open.find((choice) => foundOf(choice) === undefined);
    if (unseen !== undefined) return { ...unseen, depth: "quick" };
    const costliest = open.reduce<Choice | undefined>((most, one) => (most !== undefined && foundOf(most)!.loss >= foundOf(one)!.loss ? most : one), undefined);
    return costliest && { ...costliest, depth: "deep" };
  }

  function take(worker: ReviewWorkerPort, answer: ReviewAnswer): void {
    if (answer.kind === "bid") bids.set(answer.found.round, answer.found);
    else moves.set(answer.found.index, answer.found);
    busy.delete(worker);
    idle.add(worker);
    if (busy.size === 0 && next() === undefined) return stopIfRunning("finished");
    handOut();
    enter("running");
  }

  function stopIfRunning(to: "paused" | "failed" | "finished"): void {
    if (state !== "running") return;
    close();
    enter(to);
  }

  function cancel(): void {
    close();
    state = "cancelled";
  }

  /** What the workers had already sent may still arrive, so they are no longer listened to. */
  function close(): void {
    for (const worker of [...idle, ...busy.keys()]) {
      worker.onmessage = null;
      worker.onerror = null;
      worker.terminate();
    }
    idle.clear();
    busy.clear();
  }

  function enter(to: ReviewProgress["state"]): void {
    state = to;
    const found = choices.flatMap((choice) => foundOf(choice) ?? []);
    onProgress({
      state: to,
      findings: { bids: [...bids.values()].sort((one, other) => one.round - other.round), moves: [...moves.values()].sort((one, other) => one.index - other.index) },
      isUsable: found.length === choices.length,
      found: found.length,
      done: found.filter(({ depth }) => depth === "deep").length,
      total: choices.length
    });
  }
}
