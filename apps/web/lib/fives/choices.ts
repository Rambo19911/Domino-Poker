import { fives, type Tile } from "@domino-poker/core/classic";

/** What the player is told about a tile before it is played: what it would make of the open ends, and the points for that. */
interface Outcome {
  readonly sum: number;
  /** 0 when it scores nothing. */
  readonly points: number;
}

/** An open end a tile can go to. */
export interface TilePlace extends Outcome {
  readonly arm: fives.Arm;
}

function outcomeOf(play: fives.FivesPlay, laid: readonly fives.LaidTile[]): Outcome {
  // Whose tile it is does not count.
  const sum = fives.sumOf(fives.lay(laid, play, 0));
  return { sum, points: fives.playPoints(sum) };
}

/** Every end the tile fits. The round's first tile has none: it lies in the middle. */
export function placesOf(tile: Tile, laid: readonly fives.LaidTile[]): readonly TilePlace[] {
  if (laid.length === 0) return [];
  return fives.legalPlays([tile], laid).map((play) => ({ arm: play.end, ...outcomeOf(play, laid) }));
}

/** The most points the tile can give now. */
export function bestPoints(tile: Tile, laid: readonly fives.LaidTile[]): number {
  return Math.max(0, ...fives.legalPlays([tile], laid).map((play) => outcomeOf(play, laid).points));
}
