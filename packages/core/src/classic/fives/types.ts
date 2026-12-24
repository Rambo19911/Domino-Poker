import type { LightningState, TileRevealed } from "../../reveal";
import type {
  ClassicError,
  ClassicSetup,
  Hands,
  PassedOn,
  PassesInRow,
  Pip,
  PlaySource,
  Seat,
  Tile,
  Totals
} from "../types";

/** A way out from the first tile (`left`, `right`) or from the spinner's two short ends (`up`, `down`). */
export type Arm = "left" | "right" | "up" | "down";

/** One tile at one open end. Any tile starts the round, and it always goes `left`. */
export interface FivesPlay {
  readonly tile: Tile;
  readonly end: Arm;
}

/**
 * A tile on the table. A table is a list of these in the order they were played, because it is
 * drawn from that order. `near` touches the arm, `far` looks outwards.
 */
export interface LaidTile {
  /** `null`: the round's first tile. Its `near` is then its left number and `far` its right one. */
  readonly arm: Arm | null;
  readonly near: Pip;
  readonly far: Pip;
  readonly seat: Seat;
}

/** `counts` is what the end adds to the sum: a double both halves, a side arm without a tile nothing. */
export interface OpenEnd {
  readonly pip: Pip;
  readonly counts: number;
}

/** An arm that is not open is missing. */
export type OpenEnds = Readonly<Partial<Record<Arm, OpenEnd>>>;

/**
 * How a round ended, with the table and the hands it left, which everyone sees. `gain` is what the
 * winner got for the hands. `target`: a play reached the match's target, so the hands do not count.
 */
export type FivesRoundResult = { readonly hands: Hands; readonly laid: readonly LaidTile[] } & (
  | { readonly kind: "out" | "blocked"; readonly winner: Seat; readonly gain: number }
  | { readonly kind: "blockedTie" }
  | { readonly kind: "target"; readonly winner: Seat }
);

/** A round in the match's account. `gain` is for the hands alone, `points` all that each seat got in the round. */
export type FivesGain = { readonly round: number; readonly points: Totals } & (
  | { readonly kind: "out" | "blocked"; readonly seat: Seat; readonly gain: number }
  | { readonly kind: "blockedTie"; readonly seat: null; readonly gain: 0 }
  | { readonly kind: "target"; readonly seat: Seat; readonly gain: 0 }
);

export interface FivesPlayingPhase {
  readonly kind: "playing";
  readonly hands: Hands;
  readonly laid: readonly LaidTile[];
  /** Always a seat that can play: who can not is passed for at once. */
  readonly turn: Seat;
  readonly passesInRow: PassesInRow;
  readonly lead: Seat;
  readonly passedOn: PassedOn;
}

export interface FivesRoundOverPhase {
  readonly kind: "roundOver";
  readonly result: FivesRoundResult;
  readonly nextLead: Seat;
}

export interface FivesMatchOverPhase {
  readonly kind: "matchOver";
  /** Of the last round, so that its hands can still be shown. */
  readonly result: FivesRoundResult;
  /** First place first. */
  readonly standings: readonly Seat[];
}

export type FivesPhase = FivesPlayingPhase | FivesRoundOverPhase | FivesMatchOverPhase;

export interface FivesState {
  readonly rules: "fives";
  readonly seed: string;
  readonly target: number;
  readonly totals: Totals;
  /** The `turnId` at which each seat's total last grew, 0 before that. It breaks equal totals. */
  readonly scoredAt: Totals;
  /** From 1. */
  readonly round: number;
  /** Grows with every turn, a passed one too, so that a late command is refused. */
  readonly turnId: number;
  readonly phase: FivesPhase;
  readonly gains: readonly FivesGain[];
  /** Missing in a match nobody owns Lightning in. */
  readonly lightning?: LightningState<Tile> | undefined;
}

export type FivesSetup = ClassicSetup;

export type FivesCommand =
  | ({ readonly type: "PLAY"; readonly seat: Seat; readonly turnId: number } & FivesPlay)
  | { readonly type: "TIMEOUT"; readonly seat: Seat; readonly turnId: number }
  | { readonly type: "NEXT_ROUND" };

/** Here the core lays no opening tile itself. */
export type FivesPlaySource = Exclude<PlaySource, "opening">;

export type FivesEvent =
  | { readonly type: "ROUND_STARTED"; readonly round: number; readonly lead: Seat }
  | ({
      readonly type: "PLAYED";
      readonly seat: Seat;
      readonly source: FivesPlaySource;
      /** The open ends added up after the play, and what the player got for them. */
      readonly sum: number;
      readonly points: number;
    } & FivesPlay)
  /** Follows the `PLAYED` of a charged tile, before any pass or the end of the round. */
  | TileRevealed<Tile>
  | { readonly type: "PASSED"; readonly seat: Seat }
  | {
      readonly type: "ROUND_ENDED";
      readonly round: number;
      readonly result: FivesRoundResult;
      readonly totals: Totals;
    }
  | { readonly type: "MATCH_ENDED"; readonly standings: readonly Seat[]; readonly totals: Totals };

/** A state and the events that led to it. */
export interface FivesStep {
  readonly state: FivesState;
  readonly events: readonly FivesEvent[];
}

/** With an error the state is the very same object and there are no events. */
export interface FivesResult extends FivesStep {
  readonly errors: readonly ClassicError[];
}

export type FivesStartResult =
  | ({ readonly ok: true } & FivesStep)
  | { readonly ok: false; readonly errors: readonly ClassicError[] };
