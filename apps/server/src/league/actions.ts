import type { Seat } from "@domino-poker/core/classic";
import type { MultiplayerEvent, MultiplayerLegalMove } from "@domino-poker/core/multiplayer";

/** A press with Crystal Eye on a back of `seat`, counted from 0. The turn goes on after it. */
export type EyePress = { readonly type: "eye"; readonly seat: Seat; readonly back: number };

/** What a seat does in its turn. */
export type TableAction = { readonly type: "bid"; readonly bid: number } | ({ readonly type: "move" } & MultiplayerLegalMove) | EyePress;

/**
 * The words a run is kept in: `b3` is a bid of 3, `m65` the tile 6-5, `m50:5` the tile 5-0 led as a 5,
 * `e20` a press on the first back of seat 2. They do not name who acts: the rules know whose turn it is. Which tile a press
 * has opened they do not say either: that follows from the day's seed. Games of today lie in the database in them, so a word
 * never changes its meaning.
 */
const WORD = /^(?:b(?<bid>[0-7])|m(?<side1>[0-6])(?<side2>[0-6])(?::(?<declared>[0-6]))?|e(?<seat>[1-3])(?<back>[0-6]))$/u;

/** The word for the bid or the move a seat has just made; `undefined` when the game went on by itself. */
export function wordOf(events: readonly MultiplayerEvent[]): string | undefined {
  for (const event of events) {
    if (event.type === "BID_ACCEPTED") return `b${event.bid}`;
    if (event.type === "MOVE_ACCEPTED") return `m${event.tile.side1}${event.tile.side2}${event.declaredNumber === undefined ? "" : `:${event.declaredNumber}`}`;
  }
  return undefined;
}

/** The word for a press. No event tells of one, for events go to every seat. */
export const wordOfPress = ({ seat, back }: EyePress): string => `e${seat}${back}`;

/** In a round each of the four seats bids once and plays its seven tiles. */
const WORDS_IN_A_ROUND = 4 * (1 + 7);

/** The round in which a game with these words goes on: after the last move of one it is the next. A press takes no turn. */
export function roundOf(words: readonly string[]): number {
  const turns = words.filter((word) => !word.startsWith("e")).length;
  return 1 + Math.floor(turns / WORDS_IN_A_ROUND);
}

export function actionOf(word: string): TableAction {
  const { bid, side1, side2, declared, seat, back } = WORD.exec(word)?.groups ?? {};
  if (bid !== undefined) return { type: "bid", bid: Number(bid) };
  if (seat !== undefined) return { type: "eye", seat: Number(seat) as Seat, back: Number(back) };
  if (side1 === undefined) throw new Error("A run of the league holds a word that is no action.");
  return {
    type: "move",
    tile: { side1: Number(side1), side2: Number(side2) },
    ...(declared === undefined ? {} : { declaredNumber: Number(declared) })
  };
}

/**
 * The word a hint of the Sage is kept in: `r3t1` is one for the first tile of round 3. A turn has one hint, however often and
 * on however many devices it is asked for. These lie in the database as well.
 */
export const hintWord = (round: number, trick: number): string => `r${round}t${trick}`;

/** How many of these hints were for the round. */
export const hintsIn = (hints: readonly string[], round: number): number => hints.filter((word) => word.startsWith(`r${round}t`)).length;
