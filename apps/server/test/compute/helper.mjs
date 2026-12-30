// A child process of the tests: does what the name of its job says.
import { getPriority } from "node:os";
import process from "node:process";
import { getHeapStatistics } from "node:v8";

process.on("disconnect", () => process.exit());
process.on("message", ({ kind, given }) => {
  if (kind === "die") process.exit(given);
  if (kind === "facts") process.send({ given, priority: getPriority(), memoryMb: getHeapStatistics().heap_size_limit / 2 ** 20, env: Object.keys(process.env) });
});
process.send("ready");
