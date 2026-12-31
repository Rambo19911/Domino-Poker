import { differenceThatLasts, lookAtMoves, type Outlook } from "@domino-poker/ai";
import { autoChooser, createSeededRng, playToEnd, type Chooser } from "@domino-poker/core/multiplayer";
import { sameMove } from "@domino-poker/engine";
import { reviewDecision, type ReviewDecision } from "@domino-poker/shared";

import { botChooser } from "./bots.ts";
import { rounded, type MoveProspect } from "./gameAnalysis.ts";
import { positionId, tilesToChoose, type Position, type Puzzle } from "./puzzleShape.ts";
import { moveReasons } from "./reasons.ts";
import { averageOf, botMove, EFFORT, moveProspect, nearer, viewOf } from "./reviewEngine.ts";
import { trickTaker } from "./rounds.ts";

/** Finds puzzles in rounds that bots play. Heavy: only a script, a process that computes and the tests take it in. */

/** In points: what was played was a mistake as large as this, */
const LEAST_LOSS = 8;
/**
 * and the best move is better than every other by so much, both in the player's own points and beside the others'. A review
 * goes by the second alone. A puzzle shows one number for each tile, and the best one has to be the highest.
 */
const LEAST_LEAD = 2;
/** Computations that have to agree, each with a chance of its own. */
const COMPUTATIONS = 3;
/** What costs less than this at a first look is not looked at again. */
const LOOKS_LIKE_A_MISTAKE = 6;

/** So many of the puzzles ask for an answer to a tile that was led. Left to chance it is one of ten, for a wrong lead costs more. */
const ANSWERS = 1 / 3;
/**
 * The tiles there are to choose from, at least. With three or more to answer with, two of them nearly always do the same, and
 * none is the best: such a puzzle comes up in one round of a hundred or more.
 */
const LEAST_TILES = { lead: 3, answer: 2 };
/** An answer comes up in one round of twenty or so, a lead in one of three. */
const MOST_ROUNDS = 200;

/** Who has the player's seat in a puzzle. */
const SEAT = 0;

/**
 * Plays round after round until somebody makes a mistake with one clear remedy; `null`: that did not happen. The same seed
 * gives the same puzzle again (in Node: see the head of `bots.ts`), so the seed of a stock is as secret as its answers.
 */
export async function makePuzzle(seed: string): Promise<Puzzle | null> {
  const wanted = createSeededRng(`${seed}:kind`)() < ANSWERS ? "answer" : "lead";
  for (let round = 1; round <= MOST_ROUNDS; round += 1) {
    for (const { played, ...position } of await decisionsOf(`${seed}:${round}`)) {
      const kind = position.table.length % 4 > 0 ? "answer" : "lead";
      const puzzle = kind === wanted && tilesToChoose(position) >= LEAST_TILES[kind] ? puzzleFrom(position, played) : null;
      if (puzzle !== null) return puzzle;
    }
  }
  return null;
}

/**
 * Every tile chosen in one round, as whoever chose it saw the table. All four bid as Medium does and play by the rule of
 * thumb of the rooms' bot, so their bids make sense and their mistakes are many. With Medium's tiles a puzzle takes five times
 * as long to find.
 *
 * It is the first round of three. In the last two a player goes by the place in the game, and points alone tell too little.
 */
async function decisionsOf(seed: string): Promise<ReviewDecision[]> {
  const decisions: ReviewDecision[] = [];
  const medium = botChooser("medium");
  const chooser: Chooser = {
    bid: (state, playerId) => (state.coreState.currentRound === 1 ? medium : autoChooser).bid(state, playerId),
    async move(state, playerId) {
      const move = await autoChooser.move(state, playerId);
      if (state.coreState.currentRound === 1) decisions.push(seenFromSeat0(reviewDecision(state.coreState, [], move), state.coreState.currentPlayerIndex));
      return move;
    }
  };
  await playToEnd({ gameId: "puzzle", seed, numberOfRounds: 3 }, [chooser, chooser, chooser, chooser]);
  return decisions;
}

function seenFromSeat0(decision: ReviewDecision, own: number): ReviewDecision {
  const turned = ([...bySeat]: ReviewDecision["bids"]): ReviewDecision["bids"] => [...bySeat.slice(own), ...bySeat.slice(0, own)] as ReviewDecision["bids"];
  return {
    ...decision,
    bids: turned(decision.bids),
    tricksWon: turned(decision.tricksWon),
    table: decision.table.map((play) => ({ ...play, seat: (play.seat - own + 4) % 4 }))
  };
}

/** `null`: `played` was no great mistake, or it is not clear enough what was better. */
export function puzzleFrom(position: Position, played: ReviewDecision["played"]): Puzzle | null {
  const id = positionId(position);
  const mistake = position.legal.findIndex((move) => sameMove(botMove(position, move), botMove(position, played)));
  const first = compared(position, `${id}:first`, { looks: 1, tile: EFFORT.quick }).map(({ ahead }) => ahead);
  if (Math.max(...first) - first[mistake]! < LOOKS_LIKE_A_MISTAKE) return null;

  const found: Outlook[][] = [];
  const bests = new Set<number | null>();
  while (found.length < COMPUTATIONS) {
    found.push(compared(position, `${id}:${found.length}`, EFFORT));
    // What they come to together is what the player is shown, so that has to be as clear.
    for (const one of [found.at(-1)!, averageOf(found)]) bests.add(clearBest(one.map((outlook) => moveProspect(outlook, SEAT)), mistake));
    if (bests.size > 1 || bests.has(null)) return null;
  }
  const outlooks = averageOf(found);
  const best = [...bests][0]!;
  const reasons = position.legal.map((_move, wrong) => (wrong === best ? [] : reasonsAgainst(position, outlooks, [wrong, best])));
  if (reasons.some((told, move) => told.length === 0 && move !== best)) return null;
  return { id, decision: position, options: outlooks.map((outlook) => moveProspect(outlook, SEAT)), best, reasons };
}

/** The best of the moves, where it leads by enough and `mistake` was one; else `null`. */
function clearBest(options: readonly MoveProspect[], mistake: number): number | null {
  const best = [...options.keys()].reduce((one, other) => (options[other]!.ahead > options[one]!.ahead ? other : one));
  const lost = (move: number, by: "ahead" | "points"): number => rounded(options[best]![by] - options[move]![by], 10);
  const leads = options.every((_one, move) => move === best || Math.min(lost(move, "ahead"), lost(move, "points")) >= LEAST_LEAD);
  return leads && lost(mistake, "ahead") >= LEAST_LOSS ? best : null;
}

/** What each of the moves brings, all of them looked at equally hard. */
function compared(position: Position, chance: string, { looks, tile }: Pick<typeof EFFORT, "looks" | "tile">): Outlook[] {
  const view = viewOf(position, SEAT);
  const moves = position.legal.map((move) => botMove(position, move));
  const found = Array.from({ length: looks }, (_none, nth) => lookAtMoves(view, createSeededRng(`${chance}:${nth}`), { playouts: tile, moves }));
  return nearer(averageOf(found), SEAT, differenceThatLasts(view));
}

function reasonsAgainst(position: Position, outlooks: readonly Outlook[], [wrong, best]: readonly [number, number]): Puzzle["reasons"][number] {
  const { legal, table } = position;
  const trick = [...table.slice(table.length - (table.length % 4)), { seat: SEAT, ...legal[wrong]! }];
  // Who takes the trick is known only when the player's tile ends it.
  const taker = trick.length === 4 ? trickTaker(trick) : null;
  return moveReasons(viewOf(position, SEAT), taker, [botMove(position, legal[wrong]!), botMove(position, legal[best]!)], [outlooks[wrong]!, outlooks[best]!]);
}
