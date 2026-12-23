import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import type { ReviewOutcome } from "../../lib/review/reviewedMove";
import { startReview, type ReviewAsk, type ReviewProgress, type ReviewWorkerPort } from "../../lib/review/reviewRun";
import { playBoth } from "./randomGames";

const { single, rounds } = playBoth(0);
const { decisions } = single;
const review: MatchReview = { matchId: "m", rounds, seat: 0, names: ["Marta", "AI 1", "AI 2", "AI 3"], decisions: [...decisions] };
const outcome = (index: number): ReviewOutcome => ({ index, skipped: "forced" });

/** Holds what it is asked and answers when told to. */
class FakeWorker implements ReviewWorkerPort {
  onmessage: ReviewWorkerPort["onmessage"] = null;
  onerror: ReviewWorkerPort["onerror"] = null;
  terminated = false;
  asked: ReviewAsk | null = null;
  postMessage(ask: ReviewAsk): void {
    this.asked = ask;
  }
  terminate(): void {
    this.terminated = true;
  }
  answer(index: number): void {
    this.onmessage?.({ data: outcome(index) } as MessageEvent<ReviewOutcome>);
  }
}

function started() {
  const workers: FakeWorker[] = [];
  const told: ReviewProgress[] = [];
  const run = startReview(review, (progress) => told.push(progress), () => {
    workers.push(new FakeWorker());
    return workers.at(-1)!;
  });
  return { run, workers, told, latest: () => told.at(-1)! };
}

describe("going over a game", () => {
  it("tells of each decision as it is done, and closes the worker with the last", () => {
    const { workers, told, latest } = started();
    expect(workers[0]!.asked).toEqual({ review, from: 0 });
    expect(latest()).toMatchObject({ state: "running", outcomes: [], done: 0 });
    decisions.forEach((_decision, index) => {
      expect(workers[0]!.terminated).toBe(false);
      workers[0]!.answer(index);
      expect(latest().outcomes).toEqual(decisions.slice(0, index + 1).map((_one, nth) => outcome(nth)));
    });
    expect(latest().state).toBe("finished");
    expect(latest().done).toBe(latest().total);
    expect(workers).toHaveLength(1);
    expect(workers[0]!.terminated).toBe(true);
    expect(told.every(({ done }, nth) => nth === 0 || done >= told[nth - 1]!.done)).toBe(true);
  });

  it("counts only the decisions there is something to look at in", () => {
    const open = decisions.filter(({ legal, bids, tricksWon, hand }) => legal.length > 1 && bids[0] >= tricksWon[0] && bids[0] - tricksWon[0] <= hand.length);
    expect(open.length).toBeGreaterThan(0);
    expect(open.length).toBeLessThan(decisions.length);
    expect(started().latest().total).toBe(open.length);
  });

  it("pauses at once, and goes on in a new worker from the decision it was at", () => {
    const { run, workers, latest } = started();
    workers[0]!.answer(0);
    workers[0]!.answer(1);
    run.pause();
    expect(workers[0]!.terminated).toBe(true);
    expect(latest().state).toBe("paused");
    workers[0]!.answer(2);
    expect(latest().outcomes).toHaveLength(2);
    run.resume();
    run.resume();
    expect(workers).toHaveLength(2);
    expect(workers[1]!.asked!.from).toBe(2);
    workers[1]!.answer(2);
    expect(latest()).toMatchObject({ state: "running", outcomes: [outcome(0), outcome(1), outcome(2)] });
  });

  it("tells nothing more once it is cancelled, and cannot be taken up again", () => {
    const { run, workers, told } = started();
    const before = told.length;
    run.cancel();
    workers[0]!.answer(0);
    run.pause();
    run.resume();
    expect(workers).toHaveLength(1);
    expect(workers[0]!.terminated).toBe(true);
    expect(told).toHaveLength(before);
  });

  it("says so when the worker breaks, and can try again from there", () => {
    const { run, workers, latest } = started();
    workers[0]!.answer(0);
    workers[0]!.onerror!({} as ErrorEvent);
    expect(latest()).toMatchObject({ state: "failed", outcomes: [outcome(0)] });
    expect(workers[0]!.terminated).toBe(true);
    run.resume();
    expect(workers[1]!.asked!.from).toBe(1);
    expect(latest().state).toBe("running");
  });

  it("says so where no worker can start", () => {
    const told: ReviewProgress[] = [];
    startReview(review, (progress) => told.push(progress), () => {
      throw new Error("no Worker here");
    });
    expect(told.at(-1)!.state).toBe("failed");
  });
});
