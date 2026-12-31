import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

import { puzzleSchema } from "../src/puzzleShape.ts";

/** `scripts/puzzles.mjs`, as it is started by hand. It takes the package as it was built last. */
const ROOT = join(import.meta.dirname, "..", "..", "..");
const run = (...options: string[]) => spawnSync(process.execPath, [join(ROOT, "scripts", "puzzles.mjs"), "--workers=1", ...options], { encoding: "utf8" });

let folder: string;
beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), "puzzles-"))));
afterEach(() => rmSync(folder, { recursive: true, force: true }));

it("writes one puzzle a line, and started again goes on after what is whole", { timeout: 240_000 }, () => {
  const out = join(folder, "stock", "puzzles.jsonl");
  const lines = (): string[] => readFileSync(out, "utf8").split("\n");
  expect(run("--count=1", "--seed=quick-11", `--out=${out}`)).toMatchObject({ status: 0, stderr: "" });
  const [line, ...rest] = lines();
  expect(rest).toEqual([""]);
  expect(puzzleSchema.safeParse(JSON.parse(line!)).success).toBe(true);

  appendFileSync(out, '{"id":"cut o');
  expect(run("--count=1", `--out=${out}`)).toMatchObject({ status: 0, stderr: "" });
  expect(lines()).toEqual([line, ""]);
  // The seed that was named is the one it goes on with, and what it has given already is not made again.
  expect(JSON.parse(readFileSync(`${out}.seeds.json`, "utf8"))).toEqual({ "quick-11": 1 });
});

it("writes nothing where git would take the answers in", () => {
  const out = join(ROOT, "packages", "analyst", "answers.jsonl");
  const { status, stderr } = run("--count=1", `--out=${out}`);
  expect({ status, stderr }).toEqual({ status: 1, stderr: expect.stringContaining("lies in a repository") });
  expect([out, `${out}.seeds.json`].filter(existsSync)).toEqual([]);
});
