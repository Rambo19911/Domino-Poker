import type { DominoTile } from "../types";

/** A place in the pyramid, 0 to 27: row by row from the top, each row from the left. */
export type Position = number;

/** How many places for waiting tiles a game has. */
export type Pockets = 1 | 2 | 3;

/** The full set of 28 tiles, each at its position. */
export type Deal = readonly DominoTile[];

export type Move =
  /** 0-0 or 6-6 leaves by itself. */
  | { readonly kind: "alone"; readonly at: Position }
  /** Two tiles that make 12 leave together, from the pyramid or from a pocket. */
  | { readonly kind: "pair"; readonly at: Position; readonly with: Position }
  /** A free tile goes into the first empty pocket. */
  | { readonly kind: "park"; readonly at: Position };

/** `stuck`: tiles remain and no move is left. `cleared`: the pyramid and the pockets are empty. */
export type Status = "playing" | "stuck" | "cleared";

export interface PyramidPosition {
  /** Still in the pyramid. */
  readonly left: readonly Position[];
  /** In the pyramid with no tile lying on it. */
  readonly free: readonly Position[];
  /** The pockets from the left; `null` is an empty one. A parked tile keeps the position it came from. */
  readonly slots: readonly (Position | null)[];
  /** Every park so far, also of tiles that have left their pocket. */
  readonly parks: number;
  readonly status: Status;
}

export type MoveError =
  /** Can not be read, names a position that does not exist, or a tile with itself. */
  | "bad_move"
  /** All is cleared already. */
  | "over"
  | "not_here"
  | "covered"
  | "not_alone"
  | "goes_alone"
  | "not_twelve"
  | "already_parked"
  | "pockets_full";

export interface Replay {
  readonly position: PyramidPosition;
  /** The first wrong move, by its index; `position` is then the one before it. */
  readonly error: { readonly at: number; readonly code: MoveError } | null;
}
