import { availableParallelism } from "node:os";
import process from "node:process";
import { isMainThread, parentPort, Worker, workerData } from "node:worker_threads";

import { adviseMove, chooseInclusionBid, createBehaviorReward, IsmctsSearcher, type SeatBehavior } from "@domino-poker/ai";
import {
  applyBid,
  applyMove,
  createGameState,
  createPlayerView,
  currentTrickSeat,
  mulberry32,
  scores,
  seatOffset,
  shuffleInPlace,
  TILE_COUNT,
  tileMask,
  type GameState,
  type Move,
  type PlayerView,
  type Seat,
  type SeatTuple
} from "@domino-poker/engine";

/**
 * What The Sage's advice is worth: the same rounds, with the same bids, are played once for each
 * way of advising, and the player at seat 0 follows the advice at every tile.
 *
 * Usage (from the repo root, after building engine, ai and bot-benchmark):
 *   node tools/bot-benchmark/dist/compareAdvice.js                                      # some minutes
 *   node tools/bot-benchmark/dist/compareAdvice.js --advice=50000 --opponents=8000      # as in the game: an hour's work
 * `--rounds`, `--seed`, `--jobs` (processors), `--bids` (samples a bid),
 * `--tables=bots,bosses,raiders`, `--bid=own,zero` and `--ways=old,blind,new` choose what is played.
 */

/**
 * `old`: the search of the bots, which plays to land the bid exactly, as The Sage did up to 8.8;
 * `blind`: the advice as it is, but not told who hunts the player;
 * `new`: the advice as it is.
 */
type Way = "old" | "blind" | "new";

const WARDEN: SeatBehavior = { objective: "denyHuman", targetSeat: 0 };
const RAIDER: SeatBehavior = { objective: "aggressiveVsHuman", targetSeat: 0 };
/** By the seat, as in apps/web/lib/boss/bosses.ts: the weekly bosses, and those on an obsidian ticket. */
const TABLES = {
  bots: [],
  bosses: [undefined, undefined, WARDEN, RAIDER],
  raiders: [undefined, RAIDER, RAIDER, RAIDER]
} satisfies Record<string, readonly SeatBehavior[]>;

interface Match {
  readonly table: keyof typeof TABLES;
  /** The player bids 0; rounds with 7 or more bid in all are left out. Otherwise the player bids as a bot does. */
  readonly bidsZero: boolean;
  readonly ways: readonly Way[];
  readonly advice: number;
  readonly opponents: number;
  readonly bidSamples: number;
  readonly seed: number;
}
interface Share extends Match {
  readonly from: number;
  readonly to: number;
}
interface Round {
  readonly points: SeatTuple<number>;
  readonly bid: number;
  readonly taken: number;
}

/** The same position is always thought over the same way, so that two rounds part only where the advice does. */
function seedOf({ seat, hand, history }: PlayerView): number {
  return history.reduce((seed, { move }) => Math.imul(seed ^ (move.tile * 8 + move.calledPip + 1), 0x01000193) ^ (seed >>> 13), Math.imul(seat + 1, 0x9e3779b1) ^ hand) >>> 0;
}

function botMove(view: PlayerView, iterations: number, behavior: SeatBehavior): Move {
  const aim = behavior === undefined ? { rewardKind: "inclusion" as const } : { reward: createBehaviorReward({ ...behavior, botSeat: view.seat }) };
  const searcher = new IsmctsSearcher(mulberry32(seedOf(view)), aim);
  searcher.sync(view);
  searcher.iterate(iterations);
  return searcher.bestMove();
}

function advised(way: Way, view: PlayerView, { advice, table }: Match): Move {
  if (way === "old") return botMove(view, advice, undefined);
  return adviseMove(view, mulberry32(seedOf(view)), { iterations: advice, behaviors: way === "new" ? TABLES[table] : [] });
}

/** `null`: too much was bid. */
function dealAndBid({ seed, bidsZero, bidSamples }: Match, nth: number): GameState | null {
  const rng = mulberry32((seed ^ Math.imul(nth + 1, 0x9e3779b1)) >>> 0);
  const tiles = Array.from({ length: TILE_COUNT }, (_none, index) => index);
  shuffleInPlace(tiles, rng);
  const hands = [0, 7, 14, 21].map((first) => tileMask(tiles.slice(first, first + 7))) as SeatTuple<number>;
  let state = createGameState(hands, (nth & 3) as Seat);
  for (let turn = 0; turn < 4; turn += 1) {
    const seat = seatOffset(state.firstSeat, turn);
    const zero = bidsZero && seat === 0;
    state = applyBid(state, seat, zero ? 0 : chooseInclusionBid(createPlayerView(state, seat), rng, { samples: bidSamples }).bid);
  }
  return bidsZero && state.bids.reduce((sum, bid) => sum + bid, 0) >= 7 ? null : state;
}

function playOut(start: GameState, way: Way, match: Match): Round {
  let state = start;
  while (state.phase === "PLAYING") {
    const seat = currentTrickSeat(state.trick);
    const view = createPlayerView(state, seat);
    const behaviors: readonly SeatBehavior[] = TABLES[match.table];
    state = applyMove(state, seat === 0 ? advised(way, view, match) : botMove(view, match.opponents, behaviors[seat]));
  }
  return { points: scores(state), bid: state.bids[0], taken: state.taken[0] };
}

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const spread = (values: readonly number[]): number => Math.sqrt(values.reduce((sum, value) => sum + (value - mean(values)) ** 2, 0) / Math.max(1, values.length - 1));
const errorOf = (values: readonly number[]): number => spread(values) / Math.sqrt(values.length);

/** The share of 1st places in games of 20 of these rounds, put together at random; a shared one counts in part. */
function firstPlaces(rounds: readonly Round[]): { readonly share: number; readonly error: number } {
  const rng = mulberry32(5);
  const pick = <T>(from: readonly T[]): T => from[Math.floor(rng() * from.length)]!;
  const shareIn = (played: readonly Round[]): number => {
    const games = Array.from({ length: 2000 }, () => {
      const sums = [0, 0, 0, 0];
      for (let round = 0; round < 20; round += 1) pick(played).points.forEach((points, seat) => (sums[seat]! += points));
      const most = Math.max(...sums);
      return sums[0] === most ? 1 / sums.filter((sum) => sum === most).length : 0;
    });
    return mean(games);
  };
  const again = Array.from({ length: 50 }, () => shareIn(rounds.map(() => pick(rounds))));
  return { share: mean(Array.from({ length: 10 }, () => shareIn(rounds))), error: spread(again) };
}

const ahead = ({ points: [own, ...others] }: Round): number => own - mean(others);

function report(ways: readonly Way[], rounds: readonly (readonly Round[])[]): void {
  const change = (nth: number, of: (round: Round) => number): string => {
    if (nth === 0) return "".padEnd(15);
    const gains = rounds.map((round) => of(round[nth]!) - of(round[0]!));
    return `(${mean(gains) < 0 ? "" : "+"}${mean(gains).toFixed(2)} ± ${errorOf(gains).toFixed(2)})`.padEnd(15);
  };
  const percent = (value: number): string => (100 * value).toFixed(1).padStart(5);
  ways.forEach((way, nth) => {
    const played = rounds.map((round) => round[nth]!);
    const withBid = played.filter(({ bid }) => bid > 0);
    const { share, error } = firstPlaces(played);
    console.log(
      `  ${way.padEnd(5)}  points ${mean(played.map(({ points }) => points[0])).toFixed(2).padStart(6)} ${change(nth, ({ points }) => points[0])}` +
        `  ahead of the others ${mean(played.map(ahead)).toFixed(2).padStart(6)} ${change(nth, ahead)}` +
        (withBid.length === 0 ? "" : `  bids above 0 made ${percent(mean(withBid.map(({ bid, taken }) => (bid === taken ? 1 : 0))))} %`) +
        `  1st of 20 rounds ${percent(share)} ± ${percent(error).trim()} %`
    );
  });
}

const playShare = (share: Share): Promise<Round[][]> =>
  new Promise((resolve, reject) => {
    new Worker(new URL(import.meta.url), { workerData: share }).once("message", resolve).once("error", reject);
  });

async function main(): Promise<void> {
  const flags = new Map(process.argv.slice(2).map((arg) => arg.replace(/^--/u, "").split("=") as [string, string]));
  const number = (name: string, otherwise: number): number => Number(flags.get(name) ?? otherwise);
  const list = <T extends string>(name: string, otherwise: readonly T[]): readonly T[] => (flags.get(name)?.split(",") as T[] | undefined) ?? otherwise;
  const rounds = number("rounds", 600);
  const jobs = Math.min(rounds, number("jobs", Math.max(1, availableParallelism() - 4)));
  const ways = list<Way>("ways", ["old", "new"]);

  for (const bid of list("bid", ["own", "zero"])) {
    for (const table of list("tables", ["bots", "bosses", "raiders"] as const)) {
      const from = Date.now();
      const match: Match = { table, bidsZero: bid === "zero", ways, advice: number("advice", 2000), opponents: number("opponents", 800), bidSamples: number("bids", 200), seed: number("seed", 77) };
      const shares = Array.from({ length: jobs }, (_none, nth) => playShare({ ...match, from: Math.floor((rounds * nth) / jobs), to: Math.floor((rounds * (nth + 1)) / jobs) }));
      const played = (await Promise.all(shares)).flat();
      console.log(`\nagainst ${table}, ${match.bidsZero ? "a bid of 0 and fewer than 7 bid in all" : "the bid a bot would make"}: ${played.length} rounds, ${Math.round((Date.now() - from) / 1000)} s`);
      report(ways, played);
    }
  }
}

if (isMainThread) {
  await main();
} else {
  const share = workerData as Share;
  const played: Round[][] = [];
  for (let nth = share.from; nth < share.to; nth += 1) {
    const start = dealAndBid(share, nth);
    if (start !== null) played.push(share.ways.map((way) => playOut(start, way, share)));
  }
  parentPort!.postMessage(played);
}
