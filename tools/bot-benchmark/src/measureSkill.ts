import { availableParallelism } from "node:os";
import process from "node:process";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

import { adviseMove, bidPlayedWell, chooseInclusionBid, chooseRolloutMove, differenceThatLasts, IsmctsSearcher, lookAtMoves, playOutBids, type Outlook } from "@domino-poker/ai";
import {
  applyBid,
  applyMove,
  createGameState,
  createPlayerView,
  currentTrickSeat,
  legalMoves,
  mulberry32,
  scores,
  seatOffset,
  shuffleInPlace,
  TILE_COUNT,
  tileMask,
  type GameState,
  type Move,
  type PlayerView,
  type Rng,
  type Seat,
  type SeatTuple
} from "@domino-poker/engine";

/**
 * Whether what the Match Analyst is told by its playouts is true, and by how much it has to be put right
 * (packages/ai/src/skill.ts). The same deals are really played out, with The Sage in the player's seat
 * against the bots: once for each bid the player could make, and from positions of random rounds once for
 * each tile. Then what was told is laid beside what came of it.
 *
 * Usage (from the repo root, after building engine, ai and bot-benchmark):
 *   node tools/bot-benchmark/dist/measureSkill.js --deals=1200    # some 20 minutes
 * `--rounds`: of tiles, where not as many as deals of bids; `--advice`, `--opponents` (iterations a move),
 * `--playouts`, `--seed`, `--jobs` (processors).
 */

interface Match {
  readonly advice: number;
  readonly opponents: number;
  readonly playouts: number;
  readonly seed: number;
}
interface Share extends Match {
  readonly from: number;
  readonly to: number;
  /** The same of the deals of bids. */
  readonly bids: readonly [number, number];
}
interface Real {
  readonly points: number;
  readonly ahead: number;
  readonly made: boolean;
}
/** Every bid of one hand, 0 to 7. */
interface Bids {
  readonly seat: Seat;
  readonly botBid: number;
  readonly told: readonly Outlook[];
  readonly real: readonly Real[];
}
/** Every tile of one position. `share`: as `differenceThatLasts` has it now. */
interface Tiles {
  readonly trick: number;
  readonly needs: boolean;
  readonly share: number;
  readonly told: readonly number[];
  readonly real: readonly number[];
}
interface Measured {
  readonly bids: readonly Bids[];
  readonly tiles: readonly Tiles[];
}

/** The same position is always thought over the same way, so that two rounds part only where the choice does. */
function chanceOf({ seat, hand, history }: PlayerView): Rng {
  return mulberry32(history.reduce((seed, { move }) => Math.imul(seed ^ (move.tile * 8 + move.calledPip + 1), 0x01000193) ^ (seed >>> 13), Math.imul(seat + 1, 0x9e3779b1) ^ hand) >>> 0);
}

function botMove(view: PlayerView, iterations: number): Move {
  const searcher = new IsmctsSearcher(chanceOf(view), { rewardKind: "inclusion" });
  searcher.sync(view);
  searcher.iterate(iterations);
  return searcher.bestMove();
}

function playOut(from: GameState, player: Seat, { advice, opponents }: Match): Real {
  let state = from;
  while (state.phase === "PLAYING") {
    const view = createPlayerView(state, currentTrickSeat(state.trick));
    const legal = legalMoves(view.hand, view.trick);
    const move = legal.length === 1 ? (legal[0] as Move) : view.seat === player ? adviseMove(view, chanceOf(view), { iterations: advice }) : botMove(view, opponents);
    state = applyMove(state, move);
  }
  const points = scores(state);
  const others = points.reduce((sum, one) => sum + one, 0) - points[player];
  return { points: points[player], ahead: points[player] - others / 3, made: state.taken[player] === state.bids[player] };
}

const viewWith = (start: GameState, seat: Seat, bids: SeatTuple<number>): PlayerView => ({ ...createPlayerView(start, seat), bids: [...bids] });
const botBid = (view: PlayerView): number => chooseInclusionBid(view, chanceOf(view), { samples: 600 }).bid;

function started(start: GameState, bids: SeatTuple<number>): GameState {
  return [0, 1, 2, 3].reduce((state, turn) => applyBid(state, seatOffset(start.firstSeat, turn), bids[seatOffset(start.firstSeat, turn)]), start);
}

function dealt(seed: number, nth: number): { readonly start: GameState; readonly player: Seat; readonly rng: Rng } {
  const rng = mulberry32((Math.imul(seed, 7919) ^ Math.imul(nth + 1, 0x9e3779b1)) >>> 0);
  const tiles = shuffleInPlace(Array.from({ length: TILE_COUNT }, (_none, index) => index), rng);
  const hands = [0, 7, 14, 21].map((first) => tileMask(tiles.slice(first, first + 7))) as SeatTuple<number>;
  return { start: createGameState(hands, (nth & 3) as Seat), player: ((nth >> 2) & 3) as Seat, rng };
}

function measureBids(match: Match, nth: number): Bids {
  const { start, player, rng } = dealt(match.seed, nth);
  const before: SeatTuple<number> = [-1, -1, -1, -1];
  // Who leads the first trick bids last.
  const order = [1, 2, 3, 4].map((turn) => seatOffset(start.firstSeat, turn));
  const at = order.indexOf(player);
  for (const seat of order.slice(0, at)) before[seat] = botBid(viewWith(start, seat, before));
  const view = viewWith(start, player, before);
  const real = [0, 1, 2, 3, 4, 5, 6, 7].map((bid) => {
    const bids: SeatTuple<number> = [...before];
    bids[player] = bid;
    for (const seat of order.slice(at + 1)) bids[seat] = botBid(viewWith(start, seat, bids));
    return playOut(started(start, bids), player, match);
  });
  return { seat: player, botBid: botBid(view), told: playOutBids(view, rng, { playouts: match.playouts }), real };
}

/** A round in which the player bids and plays now well and now anyhow. */
function measureTiles(match: Match, nth: number): Tiles[] {
  const { start, player, rng } = dealt(match.seed + 1, nth);
  const bids: SeatTuple<number> = [-1, -1, -1, -1];
  for (const turn of [1, 2, 3, 4]) {
    const seat = seatOffset(start.firstSeat, turn);
    bids[seat] = seat === player && rng() < 0.35 ? Math.floor(rng() * 4) : botBid(viewWith(start, seat, bids));
  }
  const positions: Tiles[] = [];
  let state = started(start, bids);
  while (state.phase === "PLAYING") {
    const view = createPlayerView(state, currentTrickSeat(state.trick));
    const legal = legalMoves(view.hand, view.trick);
    let move = legal[0] as Move;
    if (view.seat !== player) move = botMove(view, match.opponents);
    else if (legal.length > 1) {
      const trick = Math.floor(view.history.length / 4) + 1;
      const needed = view.bids[player] - view.taken[player];
      const from = state;
      positions.push({
        trick,
        needs: needed > 0 && needed <= 8 - trick,
        share: differenceThatLasts(view),
        told: lookAtMoves(view, rng, { playouts: match.playouts }).map(({ ahead }) => ahead),
        real: legal.map((one) => playOut(applyMove(from, one), player, match).ahead)
      });
      move = rng() < 0.4 ? (legal[Math.floor(rng() * legal.length)] as Move) : chooseRolloutMove(state, rng);
    }
    state = applyMove(state, move);
  }
  return positions;
}

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const errorOf = (values: readonly number[]): number => Math.sqrt(mean(values.map((value) => (value - mean(values)) ** 2)) / values.length);
const bestOf = (values: readonly number[]): number => values.reduce((best, value, nth) => (value > values[best]! ? nth : best), 0);

/** The line between the log odds of what was told and of what came true, that makes the latter likeliest. */
function lineOf(pairs: readonly (readonly [number, boolean])[]): string {
  let best = { from: 0, slope: 1, chance: Number.NEGATIVE_INFINITY };
  for (let from = -1; from <= 1.5; from += 0.05) {
    for (let slope = 0.6; slope <= 2; slope += 0.05) {
      const chance = pairs.reduce((sum, [told, made]) => {
        const odds = Math.min(0.995, Math.max(0.002, told));
        const real = 1 / (1 + Math.exp(-from - slope * Math.log(odds / (1 - odds))));
        return sum + Math.log(made ? real : 1 - real);
      }, 0);
      if (chance > best.chance) best = { from, slope, chance };
    }
  }
  return `from ${best.from.toFixed(2)}, slope ${best.slope.toFixed(2)}`;
}

/** What was promised by the best choice over each other one, beside what it brought. */
function promises(name: string, pairs: readonly { readonly promised: number; readonly real: number }[]): void {
  const parts = [[0.5, 1], [1, 2], [2, 4], [4, 7], [7, 12], [12, 20], [20, 60]].flatMap(([least, most]) => {
    const some = pairs.filter(({ promised }) => promised >= least! && promised < most!);
    return some.length < 20 ? [] : [`${mean(some.map(({ promised }) => promised)).toFixed(1)}→${mean(some.map(({ real }) => real)).toFixed(1)}±${errorOf(some.map(({ real }) => real)).toFixed(1)}`];
  });
  console.log(`  ${name.padEnd(22)} ${parts.join("  ")}`);
}

const over = (told: readonly number[], real: readonly number[], isAsked: (other: number, best: number) => boolean = () => true) => {
  const best = bestOf(told);
  return told.flatMap((value, nth) => (nth !== best && isAsked(nth, best) ? [{ promised: told[best]! - value, real: real[best]! - real[nth]! }] : []));
};

function reportBids(bids: readonly Bids[]): void {
  console.log(`\nbids: ${bids.length} hands\nto fit in skill.ts`);
  const pairs = (which: (bid: number) => boolean) => bids.flatMap(({ seat, told, real }) => told.flatMap(({ makes }, bid) => (which(bid) ? [[makes[seat], real[bid]!.made] as const] : [])));
  console.log(`  made with 0: ${lineOf(pairs((bid) => bid === 0))}\n  made with 1: ${lineOf(pairs((bid) => bid === 1))}\n  made with more: ${lineOf(pairs((bid) => bid > 1))}`);
  const off = (of: (told: Outlook, real: Real) => number, from: number, to: number): string => mean(bids.flatMap(({ told, real }) => told.slice(from, to).map((one, nth) => of(one, real[from + nth]!)))).toFixed(1);
  console.log(`  more with 0: ${off((told, real) => real.points - told.points, 0, 1)}, with 1: ${off((told, real) => real.points - told.points, 1, 2)}, for the others: ${off((told, real) => real.points - real.ahead - told.points + told.ahead, 0, 8)}`);
  for (const [name, put] of [["as told", (told: Outlook) => told], ["put right", bidPlayedWell]] as const) {
    const values = bids.map(({ seat, told }) => told.map((one, bid) => put(one, bid, seat).ahead));
    const real = bids.map((one) => one.real.map(({ ahead }) => ahead));
    console.log(`${name}: too much for bids 0 to 7 by ${[0, 1, 2, 3, 4, 5, 6, 7].map((bid) => mean(values.map((one, nth) => one[bid]! - real[nth]![bid]!)).toFixed(1)).join(" ")}`);
    promises("best over any other", values.flatMap((one, nth) => over(one, real[nth]!)));
    promises("over higher ones", values.flatMap((one, nth) => over(one, real[nth]!, (other, best) => other > best)));
    promises("over lower ones", values.flatMap((one, nth) => over(one, real[nth]!, (other, best) => other < best)));
    const gains = values.map((one, nth) => real[nth]![bestOf(one)]! - real[nth]![bids[nth]!.botBid]!);
    console.log(`  the best bid brings ${mean(gains).toFixed(1)} ± ${errorOf(gains).toFixed(1)} more than the bot's, promised ${mean(values.map((one, nth) => one[bestOf(one)]! - one[bids[nth]!.botBid]!)).toFixed(1)}`);
  }
}

function reportTiles(tiles: readonly Tiles[]): void {
  console.log(`\ntiles: ${tiles.length} positions`);
  const pairs = tiles.flatMap(({ told, real, ...position }) => over(told, real).map((pair) => ({ ...pair, ...position })));
  // The sums of both, not a line through the pairs: a handful of differences of 60 and more would decide that.
  const share = (some: typeof pairs): string => {
    const promised = mean(some.map((pair) => pair.promised));
    return `${(mean(some.map(({ real }) => real)) / promised).toFixed(2)}±${(errorOf(some.map(({ real }) => real)) / promised).toFixed(2)}`;
  };
  for (const needs of [true, false]) {
    const some = pairs.filter((pair) => pair.needs === needs && pair.promised < 60);
    console.log(`  of a difference lasts, for who ${needs ? "needs tricks" : "needs none"}: ${share(some)}; in tricks 1-2 ${share(some.filter(({ trick }) => trick < 3))}, 3-4 ${share(some.filter(({ trick }) => trick === 3 || trick === 4))}, 5-7 ${share(some.filter(({ trick }) => trick > 4))}`);
  }
  promises("as told", pairs);
  promises("put right", pairs.map(({ promised, real, share: lasts }) => ({ promised: promised * lasts, real })));
}

async function main(): Promise<void> {
  const flags = new Map(process.argv.slice(2).map((arg) => arg.replace(/^--/u, "").split("=") as [string, string]));
  const number = (name: string, otherwise: number): number => Number(flags.get(name) ?? otherwise);
  const deals = number("deals", 1200);
  const rounds = number("rounds", deals);
  const jobs = Math.min(Math.max(deals, rounds), number("jobs", Math.max(1, availableParallelism() - 4)));
  const match: Match = { advice: number("advice", 4000), opponents: number("opponents", 2000), playouts: number("playouts", 4000), seed: number("seed", 1) };
  const from = Date.now();
  const measured = await Promise.all(
    Array.from({ length: jobs }, (_none, nth) => {
      const workerData: Share = { ...match, from: Math.floor((rounds * nth) / jobs), to: Math.floor((rounds * (nth + 1)) / jobs), bids: [Math.floor((deals * nth) / jobs), Math.floor((deals * (nth + 1)) / jobs)] };
      return new Promise<Measured>((resolve, reject) => void new Worker(new URL(import.meta.url), { workerData }).once("message", resolve).once("error", reject));
    })
  );
  console.log(`${deals} deals of bids, ${rounds} rounds of tiles, ${Math.round((Date.now() - from) / 1000)} s`);
  if (deals > 0) reportBids(measured.flatMap(({ bids }) => bids));
  reportTiles(measured.flatMap(({ tiles }) => tiles));
}

if (isMainThread) {
  await main();
} else {
  const share = workerData as Share;
  const range = (from: number, to: number): number[] => Array.from({ length: to - from }, (_none, nth) => from + nth);
  parentPort!.postMessage({ bids: range(...share.bids).map((nth) => measureBids(share, nth)), tiles: range(share.from, share.to).flatMap((nth) => measureTiles(share, nth)) } satisfies Measured);
}
