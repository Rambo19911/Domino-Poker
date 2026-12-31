import { startWakeLoop, type WakeLoop } from "../cup/wakeLoop.js";
import type { ComputeProcess } from "./computeProcess.js";
import type { AnyJob, AnyJobQueue, JobKind, JobQueue, Jobs } from "./jobs.js";

export interface ComputeRunnerOptions {
  /** The jobs of a queue wait until those before it are empty. */
  readonly queues: readonly AnyJobQueue[];
  readonly start: () => ComputeProcess;
  readonly log: (line: string) => void;
}

/** So often it is looked whether something waits, beside each time somebody says so. */
export const LOOK_MS = 60_000;
/** A job that takes longer will not end by itself. */
export const JOB_LIMIT_MS = 20 * 60_000;
/** So many times is a job given before it is given up. */
const TRIES = 3;

/** A queue, and what this server has seen of its jobs. A server that starts anew knows nothing of it and tries again. */
interface Line {
  readonly queue: AnyJobQueue;
  readonly failures: Map<string, number>;
  readonly setAside: Set<string>;
}

/**
 * What takes seconds or minutes to work out is given to a process of its own, one job after another. That process has only
 * the time nobody else wants, so no game waits for it, and one that runs out of memory takes no game with it.
 *
 * The process is there while a job waits, and no longer. A job that ends it, or does not end, is given again, and after
 * the third time given up. What fails otherwise, the database or the start of a process, is no fault of a job: the work
 * goes on a minute later.
 */
export class ComputeRunner {
  private readonly lines: readonly Line[];
  private loop: WakeLoop | undefined;
  private process: ComputeProcess | undefined;
  private stopped = false;

  constructor(private readonly options: ComputeRunnerOptions) {
    this.lines = options.queues.map((queue) => ({ queue, failures: new Map(), setAside: new Set() }));
  }

  start(): void {
    this.loop = startWakeLoop(() => this.workOff(), LOOK_MS, "compute");
  }

  /** A job may wait now: it does not have to until the next minute. */
  nudge(): void {
    this.loop?.kick();
  }

  /**
   * Ends the process, whatever it is at: the job is done again after the next start. From the call on nothing is counted
   * against a job. Resolves when the process is gone and nothing asks the database any more.
   */
  async stop(): Promise<void> {
    this.stopped = true;
    this.process?.kill();
    await this.loop?.stop();
  }

  private async workOff(): Promise<void> {
    try {
      while (!this.stopped && (await this.doNext()));
    } finally {
      this.process?.kill();
      this.process = undefined;
    }
  }

  /** False when nothing waits, or the server stops. */
  private async doNext(): Promise<boolean> {
    for (const line of this.lines) {
      // Each queue is of one kind, and which one does not matter from here on.
      const queue = line.queue as JobQueue<JobKind>;
      const job = await queue.next(line.setAside);
      if (this.stopped) return false;
      if (job === undefined) continue;
      const result = await this.compute(line, job.id, { kind: queue.kind, given: job.given } as AnyJob);
      if (result !== undefined) await queue.save(job.id, result as Jobs[JobKind]["result"]);
      return true;
    }
    return false;
  }

  /** `undefined`: the process has ended without a result. */
  private async compute(line: Line, id: string, job: AnyJob): Promise<unknown> {
    const process = (this.process ??= this.options.start());
    await process.ready.catch((error: unknown) => {
      if (!this.stopped) throw error;
    });
    const limit = setTimeout(() => process.kill(), JOB_LIMIT_MS);
    try {
      return await process.compute(job);
    } catch (error) {
      this.process = undefined;
      if (!this.stopped) await this.failed(line, id, error);
      return undefined;
    } finally {
      clearTimeout(limit);
    }
  }

  private async failed({ queue, failures, setAside }: Line, id: string, error: unknown): Promise<void> {
    const times = (failures.get(id) ?? 0) + 1;
    failures.set(id, times);
    this.options.log(`[compute] ${queue.kind} ${id}: no result, ${times} of ${TRIES} (${(error as Error).message})`);
    if (times < TRIES) return;
    await queue.giveUp(id);
    setAside.add(id);
  }
}
