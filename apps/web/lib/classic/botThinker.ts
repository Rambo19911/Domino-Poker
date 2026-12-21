import type { Play } from "@domino-poker/core/classic";

import { botMove, type BotAsk } from "./botMove";

/**
 * Where the Classic bots think: in a Web Worker, so the page's thread never blocks
 * on a move. Where a Worker cannot start (an old browser, the unit tests) or breaks,
 * the same `botMove` runs on the page instead: the move is the same either way.
 */
export interface BotThinker {
  think(ask: BotAsk): Promise<Play>;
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

export type BotAnswer = { readonly id: number; readonly play: Play } | { readonly id: number; readonly error: string };

/** A Worker that answers in this long is taken as hung: its moves are worked out on the page. */
export const WORKER_TIMEOUT_MS = 10_000;

/** The browser's bot Worker, or `null` where there is no `Worker`. */
export function browserBotWorker(): (() => BotWorkerPort) | null {
  if (typeof Worker === "undefined") return null;
  return () => new Worker(new URL("./botWorker.ts", import.meta.url));
}

interface Waiting {
  readonly ask: BotAsk;
  readonly resolve: (play: Play) => void;
  readonly timer: ReturnType<typeof setTimeout>;
}

export function createBotThinker(spawn: (() => BotWorkerPort) | null = browserBotWorker()): BotThinker {
  let worker: BotWorkerPort | null = null;
  let broken = spawn === null;
  let nextId = 1;
  const waiting = new Map<number, Waiting>();

  const onPage = (ask: BotAsk): Promise<Play> => Promise.resolve().then(() => botMove(ask));

  /** The Worker failed: it is dropped, and every move it owed is worked out on the page. */
  const fail = () => {
    broken = true;
    worker?.terminate();
    worker = null;
    for (const [id, entry] of waiting) {
      clearTimeout(entry.timer);
      waiting.delete(id);
      entry.resolve(botMove(entry.ask));
    }
  };

  const answer = (data: BotAnswer) => {
    const entry = waiting.get(data.id);
    if (entry === undefined) return;
    clearTimeout(entry.timer);
    waiting.delete(data.id);
    entry.resolve("play" in data ? data.play : botMove(entry.ask));
  };

  const started = (): BotWorkerPort | null => {
    if (worker !== null || broken) return worker;
    try {
      worker = spawn!();
    } catch {
      broken = true;
      return null;
    }
    worker.onmessage = (event) => answer(event.data);
    worker.onerror = fail;
    return worker;
  };

  return {
    think(ask) {
      const port = started();
      if (port === null) return onPage(ask);
      const id = nextId++;
      return new Promise<Play>((resolve) => {
        waiting.set(id, { ask, resolve, timer: setTimeout(fail, WORKER_TIMEOUT_MS) });
        port.postMessage({ id, ...ask });
      });
    },
    where: () => (broken ? "page" : "worker"),
    /**
     * Stops the Worker and drops the moves it owed (their table is gone). A later move
     * starts a new Worker: React may run a table's clean-up and then use it again.
     */
    dispose() {
      for (const entry of waiting.values()) clearTimeout(entry.timer);
      waiting.clear();
      worker?.terminate();
      worker = null;
    }
  };
}
