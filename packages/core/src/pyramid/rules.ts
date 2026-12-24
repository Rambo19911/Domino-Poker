import { tileTotalValue } from "../dominoTile";
import type { Deal, MoveError, Position } from "./types";

function pipsAt(deal: Deal, at: Position): number {
  const tile = deal[at];
  if (tile === undefined) {
    throw new Error(`The deal has no tile at position ${at}.`);
  }
  return tileTotalValue(tile);
}

/** 0-0 and 6-6: they leave by themselves, never in a pair and never through a pocket. */
export function goesAlone(deal: Deal, at: Position): boolean {
  return [0, 12].includes(pipsAt(deal, at));
}

export function pairError(deal: Deal, at: Position, other: Position): MoveError | null {
  if (goesAlone(deal, at) || goesAlone(deal, other)) {
    return "goes_alone";
  }
  return pipsAt(deal, at) + pipsAt(deal, other) === 12 ? null : "not_twelve";
}
