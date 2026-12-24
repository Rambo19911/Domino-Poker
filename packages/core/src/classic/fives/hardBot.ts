import type { MultiplayerRng } from "../../multiplayer/determinism";
import type { BotLevel } from "../bot/chooseMove";
import { sampleHands } from "../bot/hard";
import type { Hands } from "../types";
import { applyFivesCommand } from "./applyFivesCommand";
import { normalMove, normalScore, type FivesBotView } from "./bot";
import { choicesOf } from "./rules";
import type { FivesPlay, FivesState } from "./types";

/** How many deals `hard` plays out for a move. A count and not a clock, so the same seed gives the same move. */
export const HARD_PLAYOUTS = 48;

/** The bot's move, the same on the server and in the browser. Only `easy` and `hard` use `rng`. */
export function chooseFivesMove(view: FivesBotView, level: BotLevel, rng: MultiplayerRng): FivesPlay {
  if (level === "easy") {
    return view.plays[Math.floor(rng() * view.plays.length)] ?? view.plays[0];
  }
  return level === "normal" ? normalMove(view) : hardMove(view, rng);
}

/** The choice with the best lead over all the deals; of equal ones the one `normal` likes more. */
function hardMove(view: FivesBotView, rng: MultiplayerRng): FivesPlay {
  const choices = choicesOf(view.plays, view.laid);
  if (choices.length === 1) {
    return view.plays[0];
  }
  const deals = Array.from({ length: HARD_PLAYOUTS }, () => possibleHands(view, rng)).filter((hands) => hands !== undefined);
  return choices
    .map((play) => ({
      play,
      lead: deals.reduce((sum, hands) => sum + playout(view, hands, play), 0),
      normal: normalScore(view, play)
    }))
    .reduce((best, next) => (next.lead > best.lead || (next.lead === best.lead && next.normal > best.normal) ? next : best)).play;
}

/** One deal that fits all the seat knows: Classic's, which asks only which tiles are on the table, not how they lie, and never reads `plays`. */
export function possibleHands(view: FivesBotView, rng: MultiplayerRng): Hands | undefined {
  const { seat, hand, handCounts, passedOn, laid, plays } = view;
  const line = { tiles: laid.map(({ near, far }) => ({ left: near, right: far })), first: 0 };
  return sampleHands({ seat, hand, handCounts, passedOn, line, plays: [{ tile: plays[0].tile, end: "left" }] }, rng);
}

/**
 * The rest of the round in one deal, with `normal` in every seat: my points less the average of
 * the others'. Times three, so that it stays a whole number and equal leads are equal.
 */
function playout({ seat, laid, passedOn }: FivesBotView, hands: Hands, play: FivesPlay): number {
  const start: FivesState = {
    rules: "fives",
    seed: "playout",
    // The round is played to its end.
    target: Infinity,
    totals: [0, 0, 0, 0],
    scoredAt: [0, 0, 0, 0],
    round: 1,
    turnId: 0,
    gains: [],
    phase: { kind: "playing", hands, laid, turn: seat, passesInRow: 0, lead: seat, passedOn }
  };
  let { state } = applyFivesCommand(start, { type: "PLAY", seat, turnId: 0, ...play });
  while (state.phase.kind === "playing") {
    ({ state } = applyFivesCommand(state, { type: "TIMEOUT", seat: state.phase.turn, turnId: state.turnId }));
  }
  return state.totals.reduce((lead, total) => lead - total, 4 * state.totals[seat]);
}
