import { once } from "node:events";
import { parseArgs } from "node:util";
import { isMainThread, parentPort, Worker } from "node:worker_threads";

import { playDay, playTable, type PlayerName, PLAYERS } from "./days.js";
import { FOUR, missingGames, readMeasured, withGame, writeMeasured, type Game } from "./measured.js";
import { report } from "./report.js";

/**
 * How the weeks of the league go for people of four strengths. Two steps, from the root:
 *
 *   npm run simulate:league                                                # the tables, from the games that are kept
 *   npm run simulate:league -- --play --days=1000 --epic=300 --tables=400  # plays those that are missing first
 *
 * Epic takes some 25 seconds for a day, Medium 4; `--threads` (4) share them. What is played is kept in
 * `data/league-days.json`; a run that is cut off goes on where it was. After a change of the bots or of
 * `PLAYERS` take what is theirs out of that file.
 */
interface Done {
  readonly game: Game;
  readonly points: number | readonly number[];
}

const STORE_EVERY = 50;

async function play(games: readonly Game[], threads: number): Promise<void> {
  let measured = readMeasured();
  let done = 0;
  const waiting = games.values();
  const store = (): void => {
    writeMeasured(measured);
    console.log(`${done} of ${games.length} games`);
  };
  const keep = ({ game, points }: Done): void => {
    measured = withGame(measured, game, points);
    done += 1;
    if (done % STORE_EVERY === 0) store();
  };
  await Promise.all(Array.from({ length: threads }, () => playInThread(waiting, keep)));
  store();
}

/** All threads take their games from the same `waiting`. */
async function playInThread(waiting: Iterable<Game>, keep: (done: Done) => void): Promise<void> {
  const worker = new Worker(new URL(import.meta.url));
  for (const game of waiting) {
    worker.postMessage(game);
    // `once` of events fails with the worker's own error.
    const [done] = (await once(worker, "message")) as [Done];
    keep(done);
  }
  await worker.terminate();
}

async function main(): Promise<void> {
  const count = (otherwise: number) => ({ type: "string", default: String(otherwise) }) as const;
  const { values } = parseArgs({ options: { play: { type: "boolean" }, days: count(1_000), epic: count(300), tables: count(400), threads: count(4) } });
  if (values.play) {
    // Epic takes the longest, so it comes last.
    const others = (Object.keys(PLAYERS) as PlayerName[]).filter((who) => who !== "epic");
    const wanted = [...others.map((who) => [who, Number(values.days)] as const), ["tables", Number(values.tables)] as const, ["epic", Number(values.epic)] as const];
    await play(missingGames(readMeasured(), wanted), Number(values.threads));
  }
  report(readMeasured());
}

if (isMainThread) {
  await main();
} else {
  parentPort!.on("message", async (game: Game) => {
    const points = game.who === "tables" ? await playTable(FOUR, game.nth) : await playDay(game.who, game.nth);
    parentPort!.postMessage({ game, points } satisfies Done);
  });
}
