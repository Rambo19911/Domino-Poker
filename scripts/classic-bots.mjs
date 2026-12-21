// npm run classic:bots - measures how strong the Classic Domino bots are (03-bots.md).
// It plays seeded games through the real core and prints the table from 03: 4 x easy (each
// seat should win about 25 %), 1 normal vs 3 easy, 1 hard vs 3 normal, and how many bot moves
// the core refused (must be 0). A win is a won game (1st place), not a won round. The special
// bot changes seat every game (game % 4), so no seat gets the advantage.
//
//   npm run classic:bots                          10 000 games per easy/normal table, 500 hard games
//   npm run classic:bots -- --games 2000          games per easy/normal table
//   npm run classic:bots -- --hard-games 200      games in the hard vs normal table (0 skips it)
//   npm run classic:bots -- --bench               only time 1000 hard moves (median, p95) in Node
//
// The same seeds always give the same table. Bench numbers depend on the machine.

import { performance } from "node:perf_hooks";
import { parseArgs } from "node:util";

import { chooseMove, playBotMatch } from "@domino-poker/core/classic";
import { createSeededRng } from "@domino-poker/core/multiplayer";

const { values } = parseArgs({
  options: {
    games: { type: "string", default: "10000" },
    "hard-games": { type: "string", default: "500" },
    bench: { type: "boolean", default: false }
  }
});

function count(name, text) {
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0) {
    console.error(`--${name} must be a whole number, got "${text}".`);
    process.exit(2);
  }
  return value;
}

const games = count("games", values.games);
const hardGames = count("hard-games", values["hard-games"]);

/** Levels for the four seats: `special` at `seat`, `others` elsewhere. */
function seating(special, others, seat) {
  return [0, 1, 2, 3].map((s) => (s === seat ? special : others));
}

/**
 * Plays `n` games; `levelsFor(game)` gives the seats. Returns wins per seat, wins of the bot at
 * seat `game % 4` (the special one), and refused moves.
 */
function measure(name, n, levelsFor, choose = chooseMove) {
  const wins = [0, 0, 0, 0];
  let special = 0;
  let illegal = 0;
  const started = performance.now();
  for (let game = 0; game < n; game += 1) {
    const seed = `classic-bots:${name}:${game}`;
    const levels = levelsFor(game);
    const result = playBotMatch({ seed, target: 100 }, levels, createSeededRng(`rng:${seed}`), choose);
    const winner = result.standings[0];
    wins[winner] += 1;
    special += winner === game % 4 ? 1 : 0;
    illegal += result.illegal;
  }
  return { name, n, wins, special, illegal, seconds: (performance.now() - started) / 1000 };
}

const pct = (part, whole) => (whole === 0 ? "-" : `${((100 * part) / whole).toFixed(1)} %`);
/** 95 % interval half-width in percentage points. */
const margin = (part, whole) => {
  const p = part / whole;
  return whole === 0 ? "-" : `±${(196 * Math.sqrt((p * (1 - p)) / whole)).toFixed(1)}`;
};

function bench() {
  const times = [];
  const timed = (view, level, rng) => {
    if (level !== "hard") return chooseMove(view, level, rng);
    const start = performance.now();
    const move = chooseMove(view, level, rng);
    times.push(performance.now() - start);
    return move;
  };
  for (let game = 0; times.length < 1000; game += 1) {
    const seed = `classic-bots:bench:${game}`;
    playBotMatch({ seed, target: 100 }, seating("hard", "normal", game % 4), createSeededRng(`rng:${seed}`), timed);
  }
  const sorted = times.slice(0, 1000).sort((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))].toFixed(2);
  console.log(`hard move time over ${sorted.length} moves (Node ${process.version}): median ${at(0.5)} ms, p95 ${at(0.95)} ms, max ${at(1)} ms`);
}

if (values.bench) {
  bench();
} else {
  const easy = measure("easy4", games, () => ["easy", "easy", "easy", "easy"]);
  const normal = measure("normal-vs-easy", games, (game) => seating("normal", "easy", game % 4));
  const hard = measure("hard-vs-normal", hardGames, (game) => seating("hard", "normal", game % 4));

  console.log("| Measurement | Games | Result | Expected | Refused moves | Time |");
  console.log("|---|---|---|---|---|---|");
  console.log(
    `| 4 x easy | ${easy.n} | seat 0 ${pct(easy.wins[0], easy.n)}, seat 1 ${pct(easy.wins[1], easy.n)}, seat 2 ${pct(easy.wins[2], easy.n)}, seat 3 ${pct(easy.wins[3], easy.n)} (${margin(easy.wins[0], easy.n)}) | each 20-30 % | ${easy.illegal} | ${easy.seconds.toFixed(1)} s |`
  );
  for (const row of [
    { label: "1 normal vs 3 easy", m: normal, expected: ">= 35 %" },
    { label: "1 hard vs 3 normal", m: hard, expected: ">= 30 %" }
  ]) {
    const { m } = row;
    console.log(
      `| ${row.label} | ${m.n} | ${pct(m.special, m.n)} (${margin(m.special, m.n)}) | ${row.expected} | ${m.illegal} | ${m.seconds.toFixed(1)} s |`
    );
  }
  const refused = easy.illegal + normal.illegal + hard.illegal;
  console.log(`\nRefused bot moves in total: ${refused}`);
  if (refused > 0) process.exitCode = 1;
}
