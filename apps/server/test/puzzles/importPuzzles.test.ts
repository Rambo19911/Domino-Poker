import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { PuzzleStore } from "../../src/storage/PuzzleStore.js";
import { SqliteStorage } from "../../src/storage/SqliteStorage.js";
import { somePuzzle } from "./somePuzzle.js";

/** The built commands, as they are started by hand and on the server. After a change: `npm run build:server`. */
const built = (name: string): string => fileURLToPath(new URL(`../../dist/puzzles/${name}.js`, import.meta.url));

describe("from the file that was made to the days", () => {
  let folder: string;
  beforeEach(() => void (folder = mkdtempSync(join(tmpdir(), "puzzles-"))));
  afterEach(() => rmSync(folder, { recursive: true, force: true, maxRetries: 5 }));

  const start = (name: string, ...given: string[]) => {
    // In a folder without an `.env`, or the database named there would be written to.
    const { status, stdout, stderr } = spawnSync(process.execPath, [built(name), ...given], { cwd: folder, encoding: "utf8", env: { ...process.env, DATABASE_URL: join(folder, "game.db") } });
    return { status, said: `${stdout}${stderr}`.trim() };
  };
  const made = () => join(folder, "made.jsonl");
  const stock = () => join(folder, "made.stock.jsonl");
  const make = (count: number) => writeFileSync(made(), Array.from({ length: count }, (_, n) => `${JSON.stringify(somePuzzle(n + 1))}\n`).join(""));

  it("it is arranged and brought, and brought again it adds nothing", async () => {
    make(10);
    expect(start("arrangePuzzles", "--days=6", made())).toEqual({ status: 0, said: `${stock()}: 6 puzzles for the days, 4 for practice.` });
    const [first, second] = [start("importPuzzles", stock()), start("importPuzzles", stock())];
    expect([first.status, second.status]).toEqual([0, 0]);
    expect(first.said).toMatch(/^10 puzzles in the file, 10 of them new\. The days have new ones until 20\d{6}\.$/u);
    expect(second.said).toBe(first.said.replace("10 of them", "0 of them"));

    const storage = new SqliteStorage({ filename: join(folder, "game.db") });
    const puzzles = new PuzzleStore(storage);
    const brought = readFileSync(stock(), "utf8").split("\n").slice(0, 3).map((line) => JSON.parse(line).puzzle);
    expect(await puzzles.day("20270101")).toEqual(brought);
    expect(await puzzles.lasts("20270101")).toEqual({ until: "20270102", daysLeft: 1 });
    await storage.close();
  });

  it("a file that was cut off fails, and no word of a puzzle is said", () => {
    make(3);
    start("arrangePuzzles", "--days=3", made());
    writeFileSync(stock(), readFileSync(stock(), "utf8").slice(0, -40));
    expect(start("importPuzzles", stock())).toEqual({ status: 1, said: "Line 3 is not a puzzle of a stock." });
    // The file as it was made does not say which are for practice.
    expect(start("importPuzzles", made())).toEqual({ status: 1, said: "Line 1 is not a puzzle of a stock." });
    expect(start("importPuzzles", join(folder, "none"))).toEqual({ status: 1, said: "The puzzles could not be brought: Error ENOENT" });
  });

  it("more days than the puzzles are enough for are refused, and nothing is written", () => {
    make(5);
    expect(start("arrangePuzzles", "--days=6", made())).toEqual({ status: 1, said: "Only 5 of 5 are good enough for a day, and 6 are wanted." });
    expect(start("importPuzzles", stock()).status).toBe(1);
  });

  it.each([
    ["arrangePuzzles", ["made.jsonl"]],
    ["arrangePuzzles", ["--days=0", "made.jsonl"]],
    ["arrangePuzzles", ["--days=3", "made"]],
    ["importPuzzles", []],
    ["importPuzzles", ["one", "two"]]
  ])("%s %j says how it is used", (name, given) => {
    const { status, said } = start(name, ...given);
    expect([status, said]).toEqual([2, expect.stringMatching(/^Usage: /u)]);
  });
});
