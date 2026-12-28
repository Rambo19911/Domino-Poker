import { monitorEventLoopDelay, performance, PerformanceObserver } from "node:perf_hooks";
import process from "node:process";

import { answerQuestions } from "./answering.js";

/** What the server has used since it was asked before. */
export interface ServerUse {
  readonly seconds: number;
  readonly processorMs: number;
  /** The part of the time in which its one thread was at work, 0 to 1: the rest is what is left. */
  readonly busy: number;
  /** The longest time for which nobody was served. A timer on Windows is up to 16 ms late by itself. */
  readonly stoodStillMs: number;
  readonly garbage: { readonly ms: number; readonly longestMs: number };
  readonly rssMb: number;
  /** What is in use once the garbage is out; asked for only, for that stops everything. */
  readonly heapMb?: number | undefined;
}

// Loaded into the server before its own code (`--import`), for from outside neither its memory nor its pauses can be seen.
const loop = monitorEventLoopDelay({ resolution: 5 });
loop.enable();
let garbage = { ms: 0, longestMs: 0 };
new PerformanceObserver((list) => {
  for (const { duration } of list.getEntries()) garbage = { ms: garbage.ms + duration, longestMs: Math.max(garbage.longestMs, duration) };
}).observe({ entryTypes: ["gc"] });
const now = () => ({ at: performance.now(), processor: process.cpuUsage(), loop: performance.eventLoopUtilization() });
let before = now();

const MB = 1024 * 1024;

answerQuestions({
  use: ({ clean }: { readonly clean: boolean }): ServerUse => {
    const [last, next] = [before, now()];
    const { user, system } = process.cpuUsage(last.processor);
    const used = {
      seconds: (next.at - last.at) / 1_000,
      processorMs: (user + system) / 1_000,
      busy: performance.eventLoopUtilization(next.loop, last.loop).utilization,
      stoodStillMs: loop.max / 1e6,
      garbage
    };
    if (clean) globalThis.gc?.();
    const { rss, heapUsed, external } = process.memoryUsage();
    garbage = { ms: 0, longestMs: 0 };
    loop.reset();
    before = now();
    return { ...used, rssMb: rss / MB, heapMb: clean ? (heapUsed + external) / MB : undefined };
  },
  // As the live server is stopped; on Windows no process can send that to another.
  stop: () => void process.emit("SIGTERM", "SIGTERM")
});
