import { setImmediate } from "node:timers/promises";

import type { AnyJob } from "./jobs.js";
import { workOut } from "./work.js";

/**
 * The child process (`startComputeProcess`). It has no database and keeps nothing. An error in a job ends it: whoever gave
 * the job hears of that as of any other end, and what went wrong stands in the server's log.
 */

// systemd and Ctrl+C tell the server and this process in the same moment. It is the server's to end it: an end by itself would look like a crash.
for (const signal of ["SIGTERM", "SIGINT"] as const) process.on(signal, () => undefined);
// The server is gone, whatever has ended it.
process.on("disconnect", () => process.exit());

process.on("message", async (job: AnyJob) => {
  // In each pause the end of the server is heard.
  process.send!(await workOut(job, () => setImmediate()));
});
process.send!("ready");
