import type { Pip, Seat, Tile } from "../types";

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
