import type { fives } from "@domino-poker/core/classic";

import { botMove, type BotAsk } from "./botMove";

/**
 * Where the Classic bots think: in a Web Worker, so the page's thread never blocks
 * on a move. Where a Worker cannot start (an old browser, the unit tests) or breaks,
 * the same `botMove` runs on the page instead: the move is the same either way.
 */
export interface BotThinker {
  think(ask: BotAsk): Promise<fives.FivesPlay>;
  /** Where the next move will be worked out. */
  where(): "worker" | "page";
  /** Stops the Worker; see `createBotThinker`. */
  dispose(): void;
}

/** The part of a `Worker` the thinker uses. */
export interface BotWorkerPort {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<BotAnswer>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
}

export type BotAnswer = { readonly id: number; readonly play: fives.FivesPlay } | { readonly id: number; readonly error: string };

/** A Worker that answers in this long is taken as hung: its moves are worked out on the page. */
export const WORKER_TIMEOUT_MS = 10_000;

/** The browser's bot Worker, or `null` where there is no `Worker`. */
export function browserBotWorker(): (() => BotWorkerPort) | null {
  if (typeof Worker === "undefined") return null;
  return () => new Worker(new URL("./botWorker.ts", import.meta.url));
}

interface Waiting {
  readonly ask: BotAsk;
  readonly resolve: (play: fives.FivesPlay) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

const noWorker = (): BotWorkerPort => {
  throw new Error("no Worker here");
};

export function createBotThinker(spawn: (() => BotWorkerPort) | null = browserBotWorker()): BotThinker {
  return new WorkerThinker(spawn);
}

class WorkerThinker implements BotThinker {
  private readonly spawn: () => BotWorkerPort;
  private worker: BotWorkerPort | null = null;
  /** The Worker could not start or broke: the moves are worked out on the page from now on. */
  private broken: boolean;
  private nextId = 1;
  private readonly waiting = new Map<number, Waiting>();

  constructor(spawn: (() => BotWorkerPort) | null) {
    this.broken = spawn === null;
    this.spawn = spawn ?? noWorker;
  }

  think(ask: BotAsk): Promise<fives.FivesPlay> {
    const port = this.started();
    if (port === null) return Promise.resolve().then(() => botMove(ask));
    const id = this.nextId++;
    return new Promise<fives.FivesPlay>((resolve) => {
      this.waiting.set(id, { ask, resolve, timer: setTimeout(() => this.fail(port), WORKER_TIMEOUT_MS) });
      port.postMessage({ id, ...ask });
    });
  }

  where(): "worker" | "page" {
    return this.broken ? "page" : "worker";
  }

  /**
   * Stops the Worker and drops the moves it owed (their table is gone). A later move
   * starts a new Worker: React may run a table's clean-up and then use it again.
   */
  dispose(): void {
    for (const entry of this.waiting.values()) clearTimeout(entry.timer);
    this.waiting.clear();
    this.worker?.terminate();
    this.worker = null;
  }

  /** The Worker, started on the first move; `null` once the moves are the page's. */
  private started(): BotWorkerPort | null {
    if (this.worker !== null || this.broken) return this.worker;
    try {
      const worker = this.spawn();
      worker.onmessage = (event) => this.answer(event.data);
      worker.onerror = () => this.fail(worker);
      this.worker = worker;
    } catch {
      this.broken = true;
    }
    return this.worker;
  }

  private answer(data: BotAnswer): void {
    const entry = this.settle(data.id);
    entry?.resolve("play" in data ? data.play : botMove(entry.ask));
  }

  /** The Worker failed: it is dropped, and every move it owed is worked out on the page. */
  private fail(worker: BotWorkerPort): void {
    this.broken = true;
    worker.terminate();
    this.worker = null;
    for (const id of [...this.waiting.keys()]) {
      const entry = this.settle(id)!;
      entry.resolve(botMove(entry.ask));
    }
  }

  /** Takes a move off the list of those owed; `undefined` for one not (or no longer) owed. */
  private settle(id: number): Waiting | undefined {
    const entry = this.waiting.get(id);
    if (entry !== undefined) {
      clearTimeout(entry.timer);
      this.waiting.delete(id);
    }
    return entry;
  }
}
