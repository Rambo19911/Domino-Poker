import { writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import process from "node:process";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

import { adviseMove, chooseInclusionBid, describeMove, FEATURES, IsmctsSearcher, preference, SITUATIONS, situationOf, WEIGHTS } from "@domino-poker/ai";
import {
  applyBid,
  applyMove,
  createGameState,
  createPlayerView,
  currentTrickSeat,
  legalMoves,
  mulberry32,
  sameMove,
  seatOffset,
  shuffleInPlace,
  TILE_COUNT,
  tileMask,
  type GameState,
  type Move,
  type Rng,
  type Seat,
  type SeatTuple
} from "@domino-poker/engine";

/**
 * Learns how the bots and The Sage choose a tile, for the rounds that the Match Analyst plays out
 * (packages/ai/src/policy.ts): it lets them play against each other and fits, for each situation, how
 * much each thing about a move counts (a multinomial logit).
 *
 * Usage (from the repo root, after building engine, ai and bot-benchmark):
 *   node tools/bot-benchmark/dist/learnPolicy.js            # writes packages/ai/src/policyWeights.ts
 * `--rounds`, `--iterations` (a move), `--jobs` (processors).
 */

/** One choice: what is told of every legal move, and which was made. */
interface Choice {
  readonly bySage: boolean;
  readonly situation: number;
  readonly pressure: number;
  readonly moves: readonly (readonly number[])[];
  readonly chosen: number;
}
interface Share {
  readonly from: number;
  readonly to: number;
  readonly iterations: number;
}

const anySeed = (rng: Rng): Rng => mulberry32(rng() * 2 ** 32);

function playRound(nth: number, iterations: number): Choice[] {
  const rng = mulberry32(Math.imul(nth + 1, 0x9e3779b1) ^ 0x5bd1e995);
  const tiles = shuffleInPlace(Array.from({ length: TILE_COUNT }, (_none, index) => index), rng);
  const hands = [0, 7, 14, 21].map((first) => tileMask(tiles.slice(first, first + 7))) as SeatTuple<number>;
  const lead = (nth & 3) as Seat;
  const sage = ((nth >> 2) & 3) as Seat;
  const start = createGameState(hands, lead);
  const bids: SeatTuple<number> = [-1, -1, -1, -1];
  // Who leads the first trick bids last. The Sage's seat bids a little off now and then: people do.
  for (let turn = 1; turn <= 4; turn += 1) {
    const seat = seatOffset(lead, turn);
    const { bid } = chooseInclusionBid({ ...createPlayerView(start, seat), bids: [...bids] }, anySeed(rng), { samples: 200 });
    const off = seat === sage && rng() < 0.4 ? (rng() < 0.5 ? -1 : 1) : 0;
    bids[seat] = Math.min(6, Math.max(0, bid + off));
  }
  let state = [0, 1, 2, 3].reduce((round, turn) => applyBid(round, seatOffset(lead, turn), bids[seatOffset(lead, turn)]), start);

  const choices: Choice[] = [];
  while (state.phase === "PLAYING") {
    const seat = currentTrickSeat(state.trick);
    const legal = legalMoves(state.hands[seat], state.trick);
    let move = legal[0] as Move;
    if (legal.length > 1) {
      move = chooseMoveOf(state, seat, seat === sage, iterations, rng);
      choices.push(choiceOf(state, seat, seat === sage, legal, move));
      // Now and then something else is played, so that worse positions are seen as well.
      if (rng() < 0.1) move = legal[Math.floor(rng() * legal.length)] as Move;
    }
    state = applyMove(state, move);
  }
  return choices;
}

function chooseMoveOf(state: GameState, seat: Seat, isSage: boolean, iterations: number, rng: Rng): Move {
  const view = createPlayerView(state, seat);
  if (isSage) return adviseMove(view, anySeed(rng), { iterations });
  const searcher = new IsmctsSearcher(anySeed(rng), { rewardKind: "inclusion" });
  searcher.sync(view);
  searcher.iterate(iterations);
  return searcher.bestMove();
}

function choiceOf(state: GameState, seat: Seat, bySage: boolean, legal: readonly Move[], move: Move): Choice {
  const hand = state.hands[seat];
  const unseen = (state.hands[0] | state.hands[1] | state.hands[2] | state.hands[3]) & ~hand;
  const { nth, pressure } = situationOf(state, seat, bySage);
  const told = new Float64Array(FEATURES);
  const moves = legal.map((one) => {
    describeMove(state.trick, hand, unseen, one, told);
    return [...told];
  });
  return { bySage, situation: nth, pressure, moves, chosen: legal.findIndex((one) => sameMove(one, move)) };
}

/** How likely each move is with these weights. */
function chances({ moves, pressure }: Choice, weights: readonly number[]): number[] {
  const values = moves.map((told) => Math.exp(preference(Float64Array.from(told), pressure, weights)));
  const total = values.reduce((sum, value) => sum + value, 0);
  return values.map((value) => value / total);
}

/** Climbs to the weights that make the choices likeliest (Adam, with a small pull towards 0). */
function learn(choices: readonly Choice[]): number[] {
  const weights = new Array<number>(WEIGHTS).fill(0);
  const [first, second] = [new Array<number>(WEIGHTS).fill(0), new Array<number>(WEIGHTS).fill(0)];
  const rng = mulberry32(1);
  const [batch, rate] = [256, 0.03];
  for (let step = 1; step <= 6000; step += 1) {
    const slope = weights.map((weight) => -weight * 1e-3);
    for (let nth = 0; nth < batch; nth += 1) {
      const choice = choices[Math.floor(rng() * choices.length)]!;
      chances(choice, weights).forEach((chance, move) => {
        const pull = ((move === choice.chosen ? 1 : 0) - chance) / batch;
        choice.moves[move]!.forEach((value, feature) => {
          slope[feature]! += pull * value;
          slope[FEATURES + feature]! += pull * value * choice.pressure;
        });
      });
    }
    const pace = rate * Math.min(1, 2 * (1 - step / 6001));
    slope.forEach((value, nth) => {
      first[nth] = 0.9 * first[nth]! + 0.1 * value;
      second[nth] = 0.999 * second[nth]! + 0.001 * value * value;
      weights[nth]! += (pace * (first[nth]! / (1 - 0.9 ** step))) / (Math.sqrt(second[nth]! / (1 - 0.999 ** step)) + 1e-8);
    });
  }
  return weights.map((weight) => Math.round(weight * 100) / 100);
}

const SITUATION_NAMES = ["leads, needs", "leads, has all", "leads, free", "follows, needs", "follows, has all", "follows, free"];

async function main(): Promise<void> {
  const flags = new Map(process.argv.slice(2).map((arg) => arg.replace(/^--/u, "").split("=") as [string, string]));
  const number = (name: string, otherwise: number): number => Number(flags.get(name) ?? otherwise);
  const [rounds, jobs] = [number("rounds", 6000), number("jobs", Math.max(1, availableParallelism() - 4))];
  const shares = Array.from({ length: jobs }, (_none, nth): Share => ({ from: Math.floor((rounds * nth) / jobs), to: Math.floor((rounds * (nth + 1)) / jobs), iterations: number("iterations", 3000) }));
  const choices = (await Promise.all(shares.map((share) => new Promise<Choice[]>((resolve, reject) => void new Worker(new URL(import.meta.url), { workerData: share }).once("message", resolve).once("error", reject))))).flat();

  const tables = [false, true].map((bySage) =>
    Array.from({ length: SITUATIONS }, (_none, situation) => {
      const own = choices.filter((choice) => choice.bySage === bySage && choice.situation === situation);
      const [seen, unseen] = [own.filter((_choice, nth) => nth % 5 !== 0), own.filter((_choice, nth) => nth % 5 === 0)];
      const weights = learn(seen);
      const mean = (of: (choice: Choice) => number): string => ((100 * unseen.reduce((sum, choice) => sum + of(choice), 0)) / unseen.length).toFixed(0);
      const same = mean((choice) => (chances(choice, weights).reduce((best, chance, move, all) => (chance > all[best]! ? move : best), 0) === choice.chosen ? 1 : 0));
      console.log(`${bySage ? "The Sage" : "the bots"}, ${SITUATION_NAMES[situation]}: ${own.length} moves; of those not learned from the same move is likeliest in ${same} %, by chance ${mean(({ moves }) => 1 / moves.length)} %`);
      return weights;
    })
  );
  const text = ["BOT_WEIGHTS", "SAGE_WEIGHTS"].map((name, nth) => `export const ${name}: readonly (readonly number[])[] = [\n${tables[nth]!.map((weights) => `  [${weights.join(", ")}]`).join(",\n")}\n];\n`);
  writeFileSync(new URL("../../../packages/ai_bot/packages/ai/src/policyWeights.ts", import.meta.url), `// Written by tools/bot-benchmark/src/learnPolicy.ts. By situation, in the order of \`situationOf\`.\n\n${text.join("\n")}`);
}

if (isMainThread) {
  await main();
} else {
  const { from, to, iterations } = workerData as Share;
  parentPort!.postMessage(Array.from({ length: to - from }, (_none, nth) => playRound(from + nth, iterations)).flat());
}
