import { tileEquals, tileKey, type DominoTile } from "@domino-poker/core";

import { columnsOf, onColumn, type Column, type Spot, type Stage } from "./layout";
import { heldTiles, toldTiles, type AskedPuzzle, type HeldTile, type ToldTile } from "./puzzleView";
import { RISE_MS, type Phase } from "./usePhase";

/** One of the player's tiles at this moment. */
export interface OwnTile {
  /** The same from the question to the answer, so that the tile goes from one place to the other. */
  readonly key: string;
  readonly tile: DominoTile;
  readonly ways: HeldTile["ways"];
  readonly at: Spot;
  /** `null`: the answer is not there yet, or it says nothing of this tile, for it could not be played. */
  readonly told: (ToldTile & { readonly column: Column }) | null;
  /** In milliseconds, once it goes up with its column. */
  readonly risesFor?: number | undefined;
}

/** In the order of the hand, whatever the moment: a tile that changed its place in the page would jump, and lose the keyboard. */
export function ownTiles({ decision, answer }: AskedPuzzle, phase: Phase, stage: Stage): OwnTile[] {
  const held = heldTiles(decision);
  const spots = stage.handSpots(held.map(canPlay));
  const asked = held.map((one, nth): OwnTile => ({ key: tileKey(one.tile), ...one, at: spots[nth]!, told: null }));
  if (phase === "ask") return asked;

  const standing = answer === null ? makingRoom(asked, stage) : toldTiles(decision, answer).map(withColumns(phase !== "part", stage));
  return asked.flatMap((one) => (canPlay(one) ? standing.filter(({ tile }) => tileEquals(tile, one.tile)) : [one]));
}

export const canPlay = ({ ways }: Pick<HeldTile, "ways">): boolean => ways.length > 0;

/** The answer is on its way: the tiles go to where their columns will come up. */
function makingRoom(asked: readonly OwnTile[], stage: Stage): OwnTile[] {
  const playable = asked.filter(canPlay);
  const columns = columnsOf(playable.map(() => 0), stage);
  return playable.map((one, nth) => ({ ...one, at: onColumn(columns[nth]!, false, stage) }));
}

const withColumns = (isRisen: boolean, stage: Stage) => (one: ToldTile, nth: number, all: readonly ToldTile[]): OwnTile => {
  const columns = columnsOf(all.map(({ points }) => points), stage);
  const column = columns[nth]!;
  const highest = Math.max(...columns.map(({ high }) => high));
  return { key: one.key, tile: one.tile, ways: [], at: onColumn(column, isRisen, stage), told: { ...one, column }, risesFor: isRisen ? (RISE_MS * column.high) / highest : undefined };
};
