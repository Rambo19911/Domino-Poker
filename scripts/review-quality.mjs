#!/usr/bin/env node
// How true the Match Analyst's review is: see apps/web/test/review/reviewQuality.test.ts.
//
// Usage (from the repo root, after building engine, ai and shared):
//   node scripts/review-quality.mjs                     # a light look, some minutes
//   node scripts/review-quality.mjs --full --games=40   # as in the game: an hour and more
// `--jobs`: how many processes; `--games`: of 4 rounds, for each of the players that are compared.

import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";

const flags = new Map(process.argv.slice(2).map((arg) => /** @type {[string, string]} */ (arg.replace(/^--/u, "").split("="))));
const jobs = Number(flags.get("jobs") ?? Math.max(1, availableParallelism() - 4));
const folder = mkdtempSync(join(tmpdir(), "review-quality-"));

/** @param {string} share @param {"ignore" | "inherit"} output */
const run = (share, output) =>
  /** @type {Promise<void>} */ (
    new Promise((resolve, reject) => {
      const env = { ...process.env, REVIEW_QUALITY_DIR: folder, REVIEW_SHARE: share, REVIEW_GAMES: flags.get("games") ?? "24", ...(flags.has("full") ? { REVIEW_FULL: "1" } : {}) };
      const vitest = [join(import.meta.dirname, "..", "node_modules", "vitest", "vitest.mjs"), "run", "test/review/reviewQuality.test.ts"];
      spawn(process.execPath, vitest, { cwd: join(import.meta.dirname, "..", "apps", "web"), env, stdio: ["ignore", output, "inherit"] }).once("exit", (code) => (code === 0 ? resolve() : reject(new Error(`share ${share} failed`))));
    })
  );

try {
  await Promise.all(Array.from({ length: jobs }, (_none, nth) => run(`${nth}/${jobs}`, "ignore")));
  await run("sum", "inherit");
} finally {
  rmSync(folder, { recursive: true, force: true });
}
