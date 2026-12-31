import { readFileSync } from "node:fs";
import process from "node:process";

import { loadServerConfig } from "../config.js";
import { failureKind } from "../cup/failureKind.js";
import { openStorage } from "../storage/index.js";
import { PuzzleStore } from "../storage/PuzzleStore.js";
import { utcDayKey } from "../time/utcDay.js";
import { bringStock, StockError } from "./stock.js";

/**
 * Brings a stock of puzzles into the database, as often as one likes: what is there stays as it is. It runs on the server, as
 * the game's own user and in the folder of the release that runs (`deploy/release/import-puzzles.sh`):
 *
 *   node apps/server/dist/puzzles/importPuzzles.js <file>
 *
 * It never prints a puzzle, nor an error that could quote one.
 */
const [file, ...rest] = process.argv.slice(2);
if (file === undefined || rest.length > 0) {
  console.error("Usage: importPuzzles.js <file>");
  process.exit(2);
}
const storage = await openStorage(loadServerConfig().databaseUrl);
try {
  const puzzles = new PuzzleStore(storage);
  const now = Date.now();
  const { brought, added } = await bringStock(readFileSync(file, "utf8"), puzzles, now);
  const { until } = await puzzles.lasts(utcDayKey(now));
  console.log(`${brought} puzzles in the file, ${added} of them new. The days have new ones until ${until ?? "no day: there are too few"}.`);
} catch (error) {
  console.error(error instanceof StockError ? error.message : `The puzzles could not be brought: ${failureKind(error)}`);
  process.exitCode = 1;
} finally {
  await storage.close();
}
