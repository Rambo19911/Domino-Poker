import { readFileSync, writeFileSync } from "node:fs";
import process from "node:process";
import { parseArgs } from "node:util";

import { arrangeStock, readPuzzles, StockError, stockText } from "./stock.js";

/**
 * Puts what `scripts/puzzles.mjs` has made into the order in which the days take it, and keeps the rest for practice.
 * From the root of the repository, after `npm run build:server`:
 *
 *   node apps/server/dist/puzzles/arrangePuzzles.js --days=1100 <folder>/made.jsonl
 *
 * It writes `<folder>/made.stock.jsonl`, beside the other, where git sees neither, and `deploy/release/import-puzzles.sh`
 * brings that to the server.
 */
const { values, positionals } = parseArgs({ options: { days: { type: "string" } }, allowPositionals: true });
const [made] = positionals;
if (made === undefined || !made.endsWith(".jsonl") || positionals.length > 1 || !/^[1-9]\d*$/u.test(values.days ?? "")) {
  console.error("Usage: arrangePuzzles.js --days=<how many puzzles for the days> <file>.jsonl");
  process.exit(2);
}
try {
  const stock = arrangeStock(readPuzzles(readFileSync(made, "utf8")), Number(values.days));
  const file = made.replace(/\.jsonl$/u, ".stock.jsonl");
  writeFileSync(file, stockText(stock));
  console.log(`${file}: ${values.days} puzzles for the days, ${stock.filter(({ practice }) => practice).length} for practice.`);
} catch (error) {
  if (!(error instanceof StockError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
}
