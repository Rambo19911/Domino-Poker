#!/usr/bin/env node
// Makes puzzles from rounds that bots play and writes them into a file, one a line, each with its answer.
//
// Usage (from the repo root, after building engine, ai, core, shared and analyst):
//   node scripts/puzzles.mjs --count=1400 --out=../puzzles.jsonl
//   node scripts/puzzles.mjs --count=10 --seed=try --out=.cache/puzzles.jsonl --workers=2
// `--count`: how many the file shall hold in the end; stopped and started again, it goes on where it was.
// `--seed`: who knows it can make the same puzzles again, answers and all. So it is drawn by chance unless it is named, and
// kept beside the file, in `<file>.seeds.json`. Another seed adds to the same file.
// The repository is public: a file in it that git does not ignore is refused.

import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { dirname, resolve } from "node:path";
import { parseArgs } from "node:util";
import { isMainThread, parentPort, Worker } from "node:worker_threads";

const MOST_WORKERS_UNASKED = 4;

if (isMainThread) await main();
else await work();

async function work() {
  const { makePuzzle } = await import("@domino-poker/analyst/puzzle");
  parentPort.on("message", async (/** @type {string} */ seed) => parentPort.postMessage(await makePuzzle(seed)));
}

async function main() {
  const { count, out, workers, seed: asked } = options();
  const seedsFile = `${out}.seeds.json`;
  for (const file of [out, seedsFile]) refuseIfGitSeesIt(file);
  mkdirSync(dirname(out), { recursive: true });

  const ids = await idsIn(out);
  /** For each seed, the lowest number that was not worked out to its end. @type {Record<string, number>} */
  const seeds = existsSync(seedsFile) ? JSON.parse(readFileSync(seedsFile, "utf8")) : {};
  const seed = asked ?? Object.keys(seeds).at(-1) ?? randomUUID();
  seeds[seed] ??= 0;
  const save = () => replaceFile(seedsFile, `${JSON.stringify(seeds)}\n`);
  save();

  const before = ids.size;
  const started = performance.now();
  /** What is still being worked out then is made again by whoever asks for more. */
  const endWhenFull = () => {
    if (ids.size < count) return;
    console.log(`${out}: ${ids.size} puzzles, ${ids.size - before} of them new, by ${workers} of ${availableParallelism()} processors.`);
    process.exit(0);
  };
  endWhenFull();

  let next = seeds[seed];
  /** Worked out, though one with a lower number is not. @type {Set<number>} */
  const ahead = new Set();
  /** @param {number} nth @param {{ id: string } | null} puzzle */
  const take = (nth, puzzle) => {
    if (puzzle !== null && !ids.has(puzzle.id)) {
      appendFileSync(out, `${JSON.stringify(puzzle)}\n`);
      ids.add(puzzle.id);
      const minutes = (performance.now() - started) / 60_000;
      console.log(`${ids.size} of ${count}, ${(minutes / (ids.size - before)).toFixed(2)} minutes each`);
    }
    ahead.add(nth);
    while (ahead.delete(seeds[seed])) seeds[seed] += 1;
    save();
    endWhenFull();
  };
  await Promise.all(
    Array.from({ length: workers }, async () => {
      const worker = new Worker(new URL(import.meta.url));
      for (;;) {
        const nth = next++;
        take(nth, await answerOf(worker, `${seed}:${nth}`));
      }
    })
  );
}

/** @param {Worker} worker @param {string} seed @returns {Promise<{ id: string } | null>} */
function answerOf(worker, seed) {
  return new Promise((resolve, reject) => {
    worker.once("error", reject);
    worker.once("message", (puzzle) => {
      worker.off("error", reject);
      resolve(puzzle);
    });
    worker.postMessage(seed);
  });
}

function options() {
  const { values } = parseArgs({ options: { count: { type: "string" }, seed: { type: "string" }, out: { type: "string" }, workers: { type: "string" } } });
  if (values.out === undefined) stop("Where to? --out=<file>");
  const workers = values.workers ?? String(Math.min(MOST_WORKERS_UNASKED, availableParallelism()));
  return { out: resolve(values.out), seed: values.seed, count: wholeNumber("count", values.count), workers: wholeNumber("workers", workers) };
}

/** @param {string} name @param {string | undefined} value */
function wholeNumber(name, value) {
  if (!/^[1-9]\d*$/u.test(value ?? "")) stop(`--${name} is a whole number from 1 on.`);
  return Number(value);
}

/** @param {string} file */
function refuseIfGitSeesIt(file) {
  let folder = dirname(file);
  while (!existsSync(folder)) folder = dirname(folder);
  const { status, stderr } = spawnSync("git", ["check-ignore", "--quiet", file], { cwd: folder, encoding: "utf8", env: { ...process.env, LC_ALL: "C" } });
  if (status === 0 || stderr?.includes("not a git repository")) return;
  stop(status === 1 ? `${file} lies in a repository that would take it in, and the answers with it.` : `git does not say whether it would take in ${file}. ${stderr ?? ""}`);
}

/** The puzzles that are there already. A line cut off as the script was stopped is taken out. @param {string} file */
async function idsIn(file) {
  if (!existsSync(file)) return new Set();
  const { puzzleSchema } = await import("@domino-poker/analyst/puzzleShape");
  const text = readFileSync(file, "utf8");
  const whole = text.slice(0, text.lastIndexOf("\n") + 1);
  if (whole !== text) replaceFile(file, whole);
  return new Set(whole.split("\n").filter(Boolean).map((line) => puzzleSchema.parse(JSON.parse(line)).id));
}

/** Whole or not at all. @param {string} file @param {string} text */
function replaceFile(file, text) {
  writeFileSync(`${file}.new`, text);
  renameSync(`${file}.new`, file);
}

/** @param {string} why @returns {never} */
function stop(why) {
  console.error(why);
  process.exit(1);
}
