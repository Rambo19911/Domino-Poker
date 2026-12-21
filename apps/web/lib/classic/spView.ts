import { handPips, legalPlays, lineEnds, type Hands, type Pip, type PlacedTile, type Seat, type Tile } from "@domino-poker/core/classic";

import { tileEquals } from "@domino-poker/core";

import { HUMAN, type SpMatch } from "./spMatch";

/**
 * What the table shows of a match, derived and nothing else: the screen draws
 * this, the step function (`spMatch`) decides it.
 */

export interface TableView {
  readonly line: readonly PlacedTile[];
  /** Index in `line` of the round's first tile (0 for an empty line). */
  readonly first: number;
  /** Index in `line` of the tile played last, lit while the round goes on; otherwise `null`. */
  readonly last: number | null;
  readonly hands: Hands;
  /** Every hand face up: the round is over and its result is shown. */
  readonly open: boolean;
  /** Whose ring is lit: the seat to play, or the seat passing. */
  readonly turn: Seat | null;
  /** The seat that "Pass" is shown over. */
  readonly passing: Seat | null;
  /** The numbers at the two open ends while the round is played; `null` before its first tile and after it. */
  readonly ends: { readonly left: Pip; readonly right: Pip } | null;
}

export function tableView(match: SpMatch): TableView {
  const { game, beat, roundPlays } = match;
  const passing = beat.kind === "pass" ? beat.seats[0] : null;
  const phase = game.phase;
  const playing = phase.kind === "playing";
  const line = playing ? phase.line : phase.result.line;
  const shownAsPlayed = playing || passing !== null;
  const lastEnd = roundPlays[roundPlays.length - 1];
  return {
    line: line.tiles,
    first: Math.max(0, roundPlays.filter((end) => end === "left").length - 1),
    last: shownAsPlayed && lastEnd !== undefined ? (lastEnd === "left" ? 0 : line.tiles.length - 1) : null,
    hands: playing ? phase.hands : phase.result.hands,
    open: !shownAsPlayed,
    turn: passing ?? (playing ? phase.turn : null),
    passing,
    ends: shownAsPlayed ? lineEnds(line) : null
  };
}

/** The player's tiles that can be played now: none unless it is the player's turn. */
export function playableTiles(match: SpMatch): readonly Tile[] {
  const { game, beat } = match;
  if (beat.kind !== "turn" || game.phase.kind !== "playing" || game.phase.turn !== HUMAN) {
    return [];
  }
  const plays = legalPlays(game.phase.hands[HUMAN], game.phase.line);
  return game.phase.hands[HUMAN].filter((tile) => plays.some((play) => tileEquals(play.tile, tile)));
}

export type HandPips = readonly [number, number, number, number];

/** How the round ended, with every hand's pips: what the round's result writes out. */
export type Verdict =
  | {
      readonly kind: "out" | "blocked";
      readonly winner: Seat;
      readonly gain: number;
      readonly pips: HandPips;
      /** The other three hands' pips, in seat order: the gain written as an addition (R10). */
      readonly addends: readonly number[];
    }
  | {
      readonly kind: "blockedTie";
      readonly pips: HandPips;
      /** The seats that share the lowest hand (R9). */
      readonly tied: readonly Seat[];
      readonly lowest: number;
    };

export function verdict(match: SpMatch): Verdict | null {
  const { game, beat } = match;
  if (game.phase.kind === "playing" || beat.kind === "pass") {
    return null;
  }
  const { result } = game.phase;
  const pips = handsPips(result.hands);
  if (result.kind === "blockedTie") {
    const lowest = Math.min(...pips);
    return { kind: "blockedTie", pips, lowest, tied: SEATS.filter((seat) => pips[seat] === lowest) };
  }
  const addends = SEATS.filter((seat) => seat !== result.winner).map((seat) => pips[seat]);
  return { kind: result.kind, winner: result.winner, gain: result.gain, pips, addends };
}

const SEATS: readonly Seat[] = [0, 1, 2, 3];

function handsPips(hands: Hands): HandPips {
  return [handPips(hands[0]), handPips(hands[1]), handPips(hands[2]), handPips(hands[3])];
}

/** One line of the match's result: the place (R12), the seat and its points. */
export interface Place {
  readonly place: number;
  readonly seat: Seat;
  readonly total: number;
}

/** The places once the match is over and they are shown; otherwise `null`. */
export function places(match: SpMatch): readonly Place[] | null {
  const { game, beat } = match;
  if (game.phase.kind !== "matchOver" || beat.kind !== "matchEnd" || !beat.places) {
    return null;
  }
  return game.phase.standings.map((seat, index) => ({ place: index + 1, seat, total: game.totals[seat] }));
}
