import { tileEquals } from "../../dominoTile";
import type { ClassicBotView } from "../bot/view";
import { lay, legalPlays, playPoints, sumOf } from "./rules";
import type { FivesPlayerSnapshot } from "./snapshot";
import type { FivesPlay, LaidTile } from "./types";

/** All a bot knows: what its seat sees. There is no place in it for the other hands, so it can not cheat. */
export interface FivesBotView extends Omit<ClassicBotView, "line" | "plays"> {
  readonly laid: readonly LaidTile[];
  readonly plays: readonly [FivesPlay, ...FivesPlay[]];
}

/** The bot's view out of what its player is sent; `undefined` when this seat is not to play. */
export function fivesBotView({ seat, phase }: FivesPlayerSnapshot): FivesBotView | undefined {
  if (phase.kind !== "playing" || phase.turn !== seat) {
    return undefined;
  }
  const { hand, handCounts, laid, passedOn } = phase;
  const [first, ...rest] = legalPlays(hand, laid);
  return first && { seat, hand, handCounts, laid, passedOn, plays: [first, ...rest] };
}

/** Measured: `normal` wins 81 % of its matches against three `easy`, and no weights near these did better. */
export const BOT_WEIGHTS = Object.freeze({
  /** For each point the play earns. */
  points: 4,
  /** For each pip that leaves the hand. */
  pips: 0.5,
  /** For a double: it fits one number only. */
  double: 4,
  /** For each different number that stays in the hand. */
  variety: 1.5
} as const);

export function normalScore({ hand, laid, seat }: FivesBotView, play: FivesPlay): number {
  const { side1, side2 } = play.tile;
  const kept = hand.filter((tile) => !tileEquals(tile, play.tile));
  const numbers = new Set(kept.flatMap((tile) => [tile.side1, tile.side2]));
  return (
    BOT_WEIGHTS.points * playPoints(sumOf(lay(laid, play, seat))) +
    BOT_WEIGHTS.pips * (side1 + side2) +
    BOT_WEIGHTS.double * Number(side1 === side2) +
    BOT_WEIGHTS.variety * numbers.size
  );
}

/** The play with the most points for it, the first of equal ones. No dice, so the engine may ask it when a seat's time is up. */
export function normalMove(view: FivesBotView): FivesPlay {
  return view.plays
    .map((play) => ({ play, score: normalScore(view, play) }))
    .reduce((best, next) => (next.score > best.score ? next : best)).play;
}
