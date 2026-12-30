import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { EFFORT, judgeBid, judgeMove } from "@domino-poker/analyst/reviewEngine";
import type { MatchReview } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { analyseGame, choicesOf, type Findings, type Grade } from "../../lib/review/gameAnalysis";
import { toBotMove } from "../../lib/bot/playerView";
import { bot, careless, playBotGame, RANDOM, sage, SIMPLE, type Player } from "./botGames";
import { replayBid, replayFrom, type Table } from "./replayRounds";

/**
 * How true the review of a game is, over whole games: hours of work for one processor, so it is shared
 * out among several by `node scripts/review-quality.mjs`, which says how to run it. Run it after a
 * change to the search, to `skill.ts` or to `EFFORT`.
 */
const { REVIEW_QUALITY_DIR: folder, REVIEW_SHARE: share = "0/1", REVIEW_GAMES: games = "24", REVIEW_FULL: isFull } = process.env;
const [mine, shares] = share.split("/").map(Number) as [number, number];

/** `full`: as a player's own game is looked at, and rounds replayed at the strength of the hardest bot. */
const effort = isFull ? EFFORT : { quick: 1000, looks: 2, tile: 3000, bid: 2000, contenders: 3 };
const table: Table = isFull ? { player: sage(50_000), opponents: bot(20_000, 2000) } : { player: sage(4000), opponents: bot(2000) };
const ROUNDS = 4;

/** From the weakest to the strongest. */
const PLAYERS: Readonly<Record<string, Player>> = {
  random: RANDOM,
  simple: SIMPLE,
  medium: bot(8000, 1000),
  sage: sage(isFull ? 50_000 : 10_000, 5000)
};

interface Told {
  readonly player: string;
  readonly points: number;
  readonly lostInBids: number;
  readonly lostInMoves: number;
  readonly grades: readonly Grade[];
}
/** A better choice: what it was said to bring, and what it brought in the very same round. */
interface Gain {
  readonly gain: "bid" | "move";
  readonly grade: Grade;
  readonly promised: number;
  readonly real: number;
}

const lookAt = (review: MatchReview): Findings => {
  const choices = choicesOf(review);
  return {
    bids: choices.flatMap((one) => (one.kind === "bid" ? [judgeBid(review, one.round, "deep", effort)] : [])),
    moves: choices.flatMap((one) => (one.kind === "move" ? [judgeMove(review, one.index, "deep", effort)] : []))
  };
};

function gainsOf(review: MatchReview, { bids, moves }: Findings): Gain[] {
  return [
    ...bids.filter(({ loss }) => loss > 0).map(({ round, bid, best, loss, grade }) => ({ gain: "bid" as const, grade: grade!, promised: loss, real: replayBid(review, round, best, table) - replayBid(review, round, bid, table) })),
    ...moves.filter(({ loss }) => loss > 0).map(({ index, played, best, loss, grade }) => {
      const { legal, table: before } = review.decisions[index]!;
      const [bad, good] = [played, best].map((one) => replayFrom(review, index, toBotMove({ playerIndex: review.seat, ...legal[one]! }, before.length % 4 === 0), table)) as [number, number];
      return { gain: "move" as const, grade, promised: loss, real: good - bad };
    })
  ];
}

describe.skipIf(folder === undefined || share === "sum")("a share of the games", () => {
  it("is played and looked at", () => {
    const write = (line: Told | Gain): void => appendFileSync(join(folder!, `${mine}.jsonl`), `${JSON.stringify(line)}\n`);
    for (let nth = mine; nth < Number(games); nth += shares) {
      for (const [name, player] of Object.entries(PLAYERS)) {
        const review = playBotGame({ seed: `quality-${nth}`, rounds: ROUNDS, player, opponents: bot(isFull ? 8000 : 2000, 1000) });
        const findings = lookAt(review);
        const { rounds, lostInBids, lostInMoves } = analyseGame(review, findings);
        write({ player: name, points: rounds.reduce((sum, { end }) => sum + end!.points, 0), lostInBids, lostInMoves, grades: [...findings.bids, ...findings.moves].map(({ grade }) => grade!) });
        if (name !== "sage") gainsOf(review, findings).forEach(write);
      }
      // Somebody who mostly plays well makes other mistakes than one who never does.
      const review = playBotGame({ seed: `careless-${nth}`, rounds: ROUNDS, player: careless(bot(2000), 0.35), opponents: bot(2000) });
      gainsOf(review, lookAt(review)).forEach(write);
    }
  }, 24 * 3_600_000);
});

const mean = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0) / values.length;
const errorOf = (values: readonly number[]): number => Math.sqrt(mean(values.map((value) => (value - mean(values)) ** 2)) / values.length);
const say = (text: string): void => void process.stdout.write(`${text}\n`);

describe.skipIf(folder === undefined || share !== "sum")("the review of whole games", () => {
  const lines = folder === undefined || share !== "sum" ? [] : readdirSync(folder).flatMap((file) => readFileSync(join(folder, file), "utf8").trim().split("\n").map((line) => JSON.parse(line) as Told | Gain));
  const told = lines.filter((line) => "player" in line);
  const gains = lines.filter((line) => "gain" in line);

  it("puts players in the order of their strength, and finds next to nothing in what The Sage played", () => {
    const sums = Object.keys(PLAYERS).map((name) => {
      const own = told.filter(({ player }) => player === name);
      const each = (of: (one: Told) => number): number => mean(own.map(of)) / ROUNDS;
      const grades = own.flatMap((one) => one.grades);
      const right = grades.filter((grade) => grade === "best" || grade === "good").length / grades.length;
      say(`${name.padEnd(7)} a round: ${each(({ points }) => points).toFixed(1).padStart(5)} points, lost in bids ${each((one) => one.lostInBids).toFixed(1).padStart(4)}, in moves ${each((one) => one.lostInMoves).toFixed(1).padStart(4)}; precision ${(100 * right).toFixed(0)} %`);
      return { lost: each((one) => one.lostInBids + one.lostInMoves), inMoves: each((one) => one.lostInMoves), right };
    });
    for (const [nth, one] of sums.slice(1).entries()) {
      expect(one.lost).toBeLessThan(sums[nth]!.lost);
      expect(one.right).toBeGreaterThan(sums[nth]!.right);
    }
    expect(sums.at(-1)!.inMoves).toBeLessThan(1.5);
  });

  it("promises about what the better bid or tile really brings", () => {
    for (const kind of ["bid", "move"] as const) {
      for (const [least, most] of [[1, 2], [2, 5], [5, 10], [10, 20], [20, 200]] as const) {
        const some = gains.filter(({ gain, promised }) => gain === kind && promised >= least && promised < most);
        if (some.length > 1) say(`${kind.padEnd(4)} promised ${least}-${most}: ${String(some.length).padStart(4)} times, on average ${mean(some.map(({ promised }) => promised)).toFixed(1)}, really ${mean(some.map(({ real }) => real)).toFixed(1)} ± ${errorOf(some.map(({ real }) => real)).toFixed(1)}`);
      }
      const all = gains.filter(({ gain }) => gain === kind);
      const [promised, real] = [mean(all.map((one) => one.promised)), mean(all.map((one) => one.real))];
      say(`${kind.padEnd(4)} in all: promised ${promised.toFixed(1)}, really ${real.toFixed(1)} ± ${errorOf(all.map((one) => one.real)).toFixed(1)}`);
      expect(real / promised).toBeGreaterThan(0.7);
      expect(real / promised).toBeLessThan(1.4);
    }
  });
});
