import type { MatchReview } from "@domino-poker/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { GameJudge, type GameJudgeDeps } from "../../src/analyst/GameJudge.js";
import type { ComputeProcess } from "../../src/compute/computeProcess.js";
import { ComputeRunner, JOB_LIMIT_MS, LOOK_MS } from "../../src/compute/ComputeRunner.js";
import type { Job, JobQueue } from "../../src/compute/jobs.js";

/** The jobs of a game are told apart by its name, and each is worth as many points as its name is long. */
const points = (job: Job): number => job.given.game.gameId.length;

/** What the database holds. A server that starts anew finds it as it was left. */
class Table implements JobQueue<"strongBot"> {
  readonly kind = "strongBot";
  readonly results = new Map<string, number | "given up">();
  /** What the database fails at, and how often. */
  broken = { next: 0, save: 0, giveUp: 0 };
  /** A result is written once this is over. */
  writing: Promise<void> = Promise.resolve();

  constructor(
    readonly ids: string[],
    readonly tries?: number
  ) {}

  async next(setAside: ReadonlySet<string>) {
    this.fail("next");
    // As a day of the league or a review: a job that was given up is still one without a result.
    const id = this.ids.find((each) => typeof this.results.get(each) !== "number" && !setAside.has(each));
    return id === undefined ? undefined : { id, given: { level: "medium" as const, game: { gameId: id, seed: id } } };
  }

  async save(id: string, result: number): Promise<void> {
    this.fail("save");
    await this.writing;
    this.results.set(id, result);
  }

  async giveUp(id: string): Promise<void> {
    this.fail("giveUp");
    this.results.set(id, "given up");
  }

  private fail(at: keyof Table["broken"]): void {
    if (this.broken[at] === 0) return;
    this.broken[at] -= 1;
    throw new Error("no database");
  }
}

/** Every process there has been. What each does with a job is the test's. */
class Processes {
  /** The jobs that each was given. */
  readonly given: string[][] = [];
  alive = 0;
  cannotStart = 0;
  constructor(private readonly work: (id: string) => "answers" | "dies" | "thinks" = () => "answers") {}

  readonly start = (): ComputeProcess => {
    const jobs: string[] = [];
    this.given.push(jobs);
    this.alive += 1;
    let end: (error: Error) => void = () => undefined;
    const gone = new Promise<never>((_, reject) => (end = reject));
    gone.catch(() => undefined);
    let isAlive = true;
    const die = (): void => {
      if (!isAlive) return;
      isAlive = false;
      this.alive -= 1;
      end(new Error("ended with SIGKILL"));
    };
    let busy = false;
    if (this.cannotStart > 0) {
      this.cannotStart -= 1;
      die();
    }
    return {
      ready: Promise.race([gone, Promise.resolve()]),
      compute: async (job: Job) => {
        const id = job.given.game.gameId;
        expect(busy, "a job is given while another is worked out").toBe(false);
        busy = true;
        jobs.push(id);
        const does = this.work(id);
        if (does === "dies") die();
        if (does !== "answers") return gone;
        await Promise.race([gone, new Promise((resolve) => setImmediate(resolve))]);
        busy = false;
        return points(job);
      },
      // A process is gone a moment after it was told to.
      kill: () => void setImmediate(die)
    };
  };
}

const runners: ComputeRunner[] = [];
const said: string[] = [];
/** A server that has started. */
function serve(queues: readonly Table[], { start }: Processes): ComputeRunner {
  const runner = new ComputeRunner({ queues, start, log: (line) => void said.push(line) });
  runners.push(runner);
  runner.start();
  return runner;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
  vi.spyOn(console, "error").mockImplementation((line: string) => void said.push(line));
});
afterEach(async () => {
  await Promise.all(runners.splice(0).map((runner) => runner.stop()));
  said.length = 0;
  vi.useRealTimers();
  vi.restoreAllMocks();
});
/** Until nothing happens any more by itself. */
const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 100; turn += 1) await new Promise((resolve) => setImmediate(resolve));
};

describe("a job that ends its process", () => {
  it("is given again, after the third time it is saved as failed, and the others are worked out", async () => {
    const table = new Table(["bad", "good"]);
    const processes = new Processes((id) => (id === "bad" ? "dies" : "answers"));
    serve([table], processes);
    await settle();

    expect(processes.given).toEqual([["bad"], ["bad"], ["bad"], ["good"]]);
    expect([...table.results]).toEqual([["bad", "given up"], ["good", 4]]);
    expect(said).toEqual([1, 2, 3].map((time) => `[compute] strongBot bad: no result, ${time} of 3 (ended with SIGKILL)`));
  });

  it("is not looked for again, but after the next start it is", async () => {
    const table = new Table(["bad"]);
    let dies = true;
    const processes = new Processes(() => (dies ? "dies" : "answers"));
    const runner = serve([table], processes);
    await settle();
    await vi.advanceTimersByTimeAsync(LOOK_MS * 3);
    expect(processes.given).toHaveLength(3);

    await runner.stop();
    dies = false;
    serve([table], processes);
    await settle();
    expect([...table.results]).toEqual([["bad", 3]]);
  });

  it("is worked out when it goes well the second time", async () => {
    const table = new Table(["job"]);
    let times = 0;
    serve([table], new Processes(() => ((times += 1) === 1 ? "dies" : "answers")));
    await settle();
    expect([...table.results]).toEqual([["job", 3]]);
  });

  it("is told apart from one of the same name in another queue", async () => {
    const tables = [new Table(["bad"]), new Table(["bad"])];
    const processes = new Processes(() => "dies");
    serve(tables, processes);
    await settle();
    expect(processes.given).toHaveLength(6);
    expect(tables.map(({ results }) => [...results])).toEqual([[["bad", "given up"]], [["bad", "given up"]]]);
  });

  it("is given up as soon as its queue says, and only that queue's", async () => {
    const tables = [new Table(["once"], 1), new Table(["bad"])];
    const processes = new Processes(() => "dies");
    serve(tables, processes);
    await settle();
    expect(processes.given).toEqual([["once"], ["bad"], ["bad"], ["bad"]]);
    expect(said[0]).toBe("[compute] strongBot once: no result, 1 of 1 (ended with SIGKILL)");
  });

  it("is ended when it takes too long, which counts as well", async () => {
    const table = new Table(["endless"]);
    const processes = new Processes(() => "thinks");
    serve([table], processes);
    for (const times of [1, 2, 3]) {
      await settle();
      await vi.advanceTimersByTimeAsync(JOB_LIMIT_MS - 1);
      await settle();
      expect(processes.given).toHaveLength(times);
      await vi.advanceTimersByTimeAsync(1);
    }
    await settle();
    expect([...table.results]).toEqual([["endless", "given up"]]);
    expect(processes.alive).toBe(0);
  });
});

it("a round of a finished game that does not end is ended after two minutes: a bot of the league may wait behind it", async () => {
  const verdicts: unknown[] = [];
  const store: GameJudgeDeps["store"] = {
    nextUnjudged: async () => (verdicts.length > 0 ? undefined : { matchId: "m", userId: "ann", finishedAt: 0, leagueDay: null }),
    countUnjudged: async () => 1,
    saveVerdict: async (_game, _engine, verdict) => void verdicts.push(verdict)
  };
  const review: MatchReview = { matchId: "m", rounds: 7, seat: 0, names: [null, null, null, null], decisions: [], playedRounds: [] };
  const judge = new GameJudge({ store, reviews: { review: async () => review }, isOn: () => true, clock: () => 0, log: () => undefined });
  const start = (): ComputeProcess => {
    let end: (error: Error) => void = () => undefined;
    const gone = new Promise<never>((_, reject) => (end = reject));
    gone.catch(() => undefined);
    return { ready: Promise.resolve(), compute: async (job) => (job.kind === "review" ? gone : 3), kill: () => end(new Error("ended with SIGKILL")) };
  };
  const bots = new Table([]);
  const runner = new ComputeRunner({ queues: [bots, judge], start, log: () => undefined });
  runners.push(runner);
  runner.start();
  await settle();
  bots.ids.push("bot");
  await vi.advanceTimersByTimeAsync(2 * 60_000 - 1);
  await settle();
  expect([verdicts, bots.results.size]).toEqual([[], 0]);
  await vi.advanceTimersByTimeAsync(1);
  await settle();
  expect(verdicts).toEqual([null]);
  expect([...bots.results]).toEqual([["bot", 3]]);
});

describe("the work", () => {
  it("has as much time for each job as for the first", async () => {
    const table = new Table(["a", "bb"]);
    const processes = new Processes((id) => (id === "a" ? "answers" : "thinks"));
    table.writing = new Promise((resolve) => setTimeout(resolve, JOB_LIMIT_MS - 1));
    serve([table], processes);
    await settle();
    await vi.advanceTimersByTimeAsync(JOB_LIMIT_MS - 1);
    await settle();
    expect(processes.given).toEqual([["a", "bb"]]);
    await vi.advanceTimersByTimeAsync(JOB_LIMIT_MS - 1);
    await settle();
    expect([processes.given, said]).toEqual([[["a", "bb"]], []]);
  });

  it("goes on in one process while a job waits, those of the first queue first, and the process goes with the last", async () => {
    const [first, second] = [new Table(["a", "bb"]), new Table(["ccc"])];
    const processes = new Processes((id) => {
      // Comes while the last job of the first queue is worked out.
      if (id === "bb" && !first.ids.includes("dddd")) first.ids.push("dddd");
      return "answers";
    });
    serve([first, second], processes);
    await settle();
    expect(processes.given).toEqual([["a", "bb", "dddd", "ccc"]]);
    expect([...first.results, ...second.results]).toEqual([["a", 1], ["bb", 2], ["dddd", 4], ["ccc", 3]]);
    expect(processes.alive).toBe(0);
  });

  it("needs no process while nothing waits, and is looked for every minute or when somebody says so", async () => {
    const table = new Table([]);
    const processes = new Processes();
    const runner = serve([table], processes);
    await settle();
    expect(processes.given).toEqual([]);

    table.ids.push("soon");
    runner.nudge();
    await settle();
    expect(table.results.get("soon")).toBe(4);

    table.ids.push("later");
    await vi.advanceTimersByTimeAsync(LOOK_MS);
    await settle();
    expect(table.results.get("later")).toBe(5);
  });

  it("waits a minute when no process can be started, and no job is blamed for it", async () => {
    const table = new Table(["job"]);
    const processes = new Processes();
    processes.cannotStart = 5;
    serve([table], processes);
    await settle();
    for (const starts of [1, 2, 3, 4, 5]) {
      expect(processes.given).toHaveLength(starts);
      expect(table.results.size).toBe(0);
      await vi.advanceTimersByTimeAsync(LOOK_MS);
      await settle();
    }
    expect([...table.results]).toEqual([["job", 3]]);
    expect(said).toEqual(Array(5).fill("[compute] wake failed: Error"));
  });

  it.each(["next", "save"] as const)("waits a minute when the database fails at `%s`, and no job is blamed for it", async (at) => {
    const table = new Table(["job"]);
    const processes = new Processes();
    table.broken[at] = 4;
    serve([table], processes);
    for (let minute = 0; minute < 4; minute += 1) {
      await settle();
      expect(table.results.size).toBe(0);
      expect(processes.alive).toBe(0);
      await vi.advanceTimersByTimeAsync(LOOK_MS);
    }
    await settle();
    expect([...table.results]).toEqual([["job", 3]]);
  });

  it.each(["next", "save", "giveUp"] as const)("goes on with the other queues while one fails at `%s`, whichever it is", async (at) => {
    for (const broken of [0, 1]) {
      const tables = [new Table(["a", "bb"]), new Table(["ccc", "dddd"])];
      tables[broken]!.broken[at] = Infinity;
      if (at === "giveUp") tables[broken]!.ids.unshift("bad");
      const runner = serve(tables, new Processes((id) => (id === "bad" ? "dies" : "answers")));
      await settle();
      expect([tables[1 - broken]!.results.size, tables[broken]!.results.size]).toEqual([2, 0]);
      expect(said.at(-1)).toMatch(/^\[compute\] strongBot: its queue fails, and is asked again in a minute \(Error\)$/u);
      await runner.stop();
    }
  });

  it("does not forget to give a job up when the database fails at that", async () => {
    const table = new Table(["bad"]);
    table.broken.giveUp = 1;
    serve([table], new Processes(() => "dies"));
    await settle();
    expect(table.results.size).toBe(0);
    await vi.advanceTimersByTimeAsync(LOOK_MS);
    await settle();
    expect([...table.results]).toEqual([["bad", "given up"]]);
  });
});

describe("a server that stops", () => {
  it("in the middle of a job ends the process and blames nobody, and the next one does the job once", async () => {
    const table = new Table(["job"]);
    let thinks = true;
    const processes = new Processes(() => (thinks ? "thinks" : "answers"));
    // Were it counted, the third of these would give the job up.
    for (let start = 1; start <= 4; start += 1) {
      const runner = serve([table], processes);
      await settle();
      expect(processes.alive).toBe(1);
      await runner.stop();
      expect(processes.alive).toBe(0);
      runner.nudge();
      await settle();
      expect(processes.given).toHaveLength(start);
    }
    expect([table.results.size, said]).toEqual([0, []]);

    thinks = false;
    serve([table], processes);
    await settle();
    expect(processes.given.slice(4)).toEqual([["job"]]);
    expect([...table.results]).toEqual([["job", 3]]);
  });

  it("in the middle of a job asks no queue anything more: whoever has the jobs may have closed their database", async () => {
    const table = new Table(["job"]);
    const runner = serve([table], new Processes(() => "thinks"));
    await settle();
    table.broken.next = 1;
    await runner.stop();
    expect(said).toEqual([]);
    expect(table.broken.next).toBe(1);
  });

  it("while its process starts or its queue is asked has none left and nothing to say", async () => {
    const processes = new Processes();
    const asking = serve([new Table(["job"])], processes);
    await asking.stop();
    expect(processes.given).toEqual([]);

    let end: (error: Error) => void = () => undefined;
    const ready = new Promise<never>((_, reject) => (end = reject));
    const start = (): ComputeProcess => ({ ready, compute: () => ready, kill: () => end(new Error("ended with SIGKILL")) });
    const starting = new ComputeRunner({ queues: [new Table(["job"])], start, log: (line) => void said.push(line) });
    starting.start();
    await settle();
    await starting.stop();
    expect(said).toEqual([]);
  });

  it("before its work has begun has nothing to end", async () => {
    const processes = new Processes();
    const runner = new ComputeRunner({ queues: [new Table(["job"])], start: processes.start, log: (line) => void said.push(line) });
    runner.nudge();
    await runner.stop();
    expect(processes.given).toEqual([]);
  });

  it("waits for a result that is being written, so that the database is not closed under it", async () => {
    const table = new Table(["job", "next"]);
    let written: () => void = () => undefined;
    table.writing = new Promise((resolve) => (written = resolve));
    const processes = new Processes();
    const runner = serve([table], processes);
    await settle();
    let stopped = false;
    const stopping = runner.stop().then(() => (stopped = true));
    await settle();
    expect([stopped, table.results.size]).toEqual([false, 0]);

    written();
    await stopping;
    expect([...table.results]).toEqual([["job", 3]]);
    expect(processes.given).toEqual([["job"]]);
  });
});
