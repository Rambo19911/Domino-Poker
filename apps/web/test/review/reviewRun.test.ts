import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { choicesOf } from "../../lib/review/gameAnalysis";
import { startReview, workersFor, type ReviewAnswer, type ReviewAsk, type ReviewProgress, type ReviewTask, type ReviewWorkerPort } from "../../lib/review/reviewRun";
import { foundBid, foundMove } from "./findings";
import { playBoth } from "./randomGames";

const { single, rounds } = playBoth(1);
const review: MatchReview = { matchId: "m", rounds, seat: 0, names: ["Marta", "AI 1", "AI 2", "AI 3"], decisions: [...single.decisions], playedRounds: [...single.playedRounds] };
const choices = choicesOf(review);

/** Holds what it is asked and answers when told to. */
class FakeWorker implements ReviewWorkerPort {
  onmessage: ReviewWorkerPort["onmessage"] = null;
  onerror: ReviewWorkerPort["onerror"] = null;
  terminated = false;
  readonly asked: ReviewAsk[] = [];
  postMessage(ask: ReviewAsk): void {
    this.asked.push(ask);
  }
  terminate(): void {
    this.terminated = true;
  }
  /** What it is at. */
  get task(): ReviewTask {
    return this.asked.at(-1) as ReviewTask;
  }
  /** `loss`: what the choice it is at is found to have cost. */
  answer(loss = 0): void {
    const { task } = this;
    const data: ReviewAnswer = task.kind === "bid" ? { kind: "bid", found: foundBid(task.round, loss, { depth: task.depth }) } : { kind: "move", found: foundMove(review, task.index, { depth: task.depth, loss }) };
    this.onmessage?.({ data } as MessageEvent<ReviewAnswer>);
  }
}

function started(workers = 2, known?: ReviewProgress["findings"]) {
  const all: FakeWorker[] = [];
  const told: ReviewProgress[] = [];
  const spawn = () => {
    all.push(new FakeWorker());
    return all.at(-1)!;
  };
  const run = startReview(review, (progress) => told.push(progress), { workers, spawn, known });
  const open = () => all.filter(({ terminated }) => !terminated);
  return { run, all, told, open, latest: () => told.at(-1)! };
}
/** Every worker answers in turn until `isOver`. */
function work({ open, latest }: ReturnType<typeof started>, isOver: () => boolean = () => latest().state === "finished"): void {
  for (let turn = 0; !isOver() && turn < 1000; turn += 1) open()[turn % open().length]!.answer();
}

describe("going over a game", () => {
  it("looks at every choice quickly, then at every one deeply, and closes the workers with the last", () => {
    const game = started(3);
    expect(game.all.map(({ asked }) => asked[0])).toEqual([{ review }, { review }, { review }]);
    expect(game.latest()).toMatchObject({ state: "running", done: 0, total: choices.length, isUsable: false });
    work(game, () => game.latest().isUsable);
    expect(game.latest().findings.bids).toHaveLength(rounds);
    work(game);
    const tasks = game.all.flatMap(({ asked }) => asked.slice(1) as ReviewTask[]);
    for (const depth of ["quick", "deep"] as const) expect(tasks.filter((task) => task.depth === depth)).toHaveLength(choices.length);
    expect(game.latest()).toMatchObject({ state: "finished", done: choices.length, isUsable: true });
    expect(game.latest().findings.moves.map(({ index }) => index)).toEqual(choices.flatMap((one) => (one.kind === "move" ? [one.index] : [])));
    expect(game.open()).toEqual([]);
  });

  it("goes deeper first into what seems to have cost the most", () => {
    const { all } = started(1);
    choices.forEach((_choice, nth) => all[0]!.answer(nth === 3 ? 9 : nth === 5 ? 20 : 0));
    expect(all[0]!.task).toEqual({ ...choices[5], depth: "deep" });
    all[0]!.answer(20);
    expect(all[0]!.task).toEqual({ ...choices[3], depth: "deep" });
  });

  it("pauses at once, and goes on in new workers with what it was at", () => {
    const game = started();
    game.all[0]!.answer();
    const at = game.all.map(({ task }) => task);
    game.run.pause();
    expect(game.open()).toEqual([]);
    expect(game.latest().state).toBe("paused");
    game.all[1]!.answer();
    expect(game.latest().state).toBe("paused");
    game.run.resume();
    game.run.resume();
    expect(game.all).toHaveLength(4);
    expect(game.open().map(({ task }) => task)).toEqual(expect.arrayContaining(at));
    work(game);
    expect(game.latest().done).toBe(choices.length);
  });

  it("tells nothing more once it is cancelled, and cannot be taken up again", () => {
    const { run, all, told } = started();
    const before = told.length;
    run.cancel();
    all[0]!.answer();
    run.pause();
    run.resume();
    expect(all.every(({ terminated }) => terminated)).toBe(true);
    expect(told).toHaveLength(before);
  });

  it("says so when a worker breaks, and can try again with all it had found", () => {
    const game = started();
    game.all[0]!.answer();
    game.all[0]!.onerror!({} as ErrorEvent);
    expect(game.latest().state).toBe("failed");
    expect(game.latest().findings.bids).toHaveLength(1);
    expect(game.open()).toEqual([]);
    game.run.resume();
    expect(game.latest().state).toBe("running");
    expect(game.latest().findings.bids).toHaveLength(1);
  });

  it("says so where no worker can start", () => {
    const told: ReviewProgress[] = [];
    startReview(review, (progress) => told.push(progress), {
      workers: 2,
      spawn: () => {
        throw new Error("no Worker here");
      }
    });
    expect(told.at(-1)!.state).toBe("failed");
  });

  it("starts nothing where all is known, and only the rest where a part is", () => {
    const first = started();
    work(first);
    const { findings } = first.latest();
    const again = started(2, findings);
    expect(again.all).toEqual([]);
    expect(again.latest()).toMatchObject({ state: "finished", findings });
    const part = started(1, { ...findings, moves: findings.moves.slice(1) });
    expect(part.all[0]!.task).toEqual({ kind: "move", index: findings.moves[0]!.index, depth: "quick" });
  });
});

describe("how many workers there are", () => {
  it.each([[16, false, 6], [8, false, 6], [4, false, 2], [2, false, 1], [1, false, 1], [undefined, false, 2], [8, true, 2], [3, true, 1]])("%s processors, a phone: %s, makes %i", (cores, isPhone, workers) => {
    expect(workersFor(cores, isPhone)).toBe(workers);
  });
});
