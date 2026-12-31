import { fork } from "node:child_process";
import { once } from "node:events";
import { constants, setPriority } from "node:os";

import type { AnyJob } from "./jobs.js";

/** A process that works out one job at a time. */
export interface ComputeProcess {
  /** Resolves when it can be given a job, and rejects when it ends before that. */
  readonly ready: Promise<unknown>;
  /** The result. Rejects when the process ends without one. */
  compute(job: AnyJob): Promise<unknown>;
  /** Ends it at once, also in the middle of a job. */
  kill(): void;
}

const MEMORY_MB = 256;

export function startComputeProcess(script = new URL("./child.js", import.meta.url)): ComputeProcess {
  const child = fork(script, {
    execArgv: [`--max-old-space-size=${MEMORY_MB}`],
    // It needs nothing of the server's, and what is secret there stays there.
    env: {},
    stdio: ["ignore", "inherit", "inherit", "ipc"]
  });
  // From here and not by itself: on Linux a priority is that of a thread, and those it starts later take it from the first.
  if (child.pid !== undefined) setPriority(child.pid, constants.priority.PRIORITY_LOW);

  const gone = new Promise<never>((_, reject) => {
    child.on("error", reject);
    child.on("exit", (code, signal) => reject(new Error(`ended with ${signal ?? code}`)));
  });
  gone.catch(() => undefined);
  const nextMessage = (): Promise<unknown> => Promise.race([gone, once(child, "message").then(([said]) => said as unknown)]);
  return {
    ready: nextMessage(),
    compute(job) {
      const result = nextMessage();
      child.send(job);
      return result;
    },
    kill: () => void child.kill("SIGKILL")
  };
}
