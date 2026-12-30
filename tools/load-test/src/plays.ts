import type { Move, StateSnapshotEvent } from "@domino-poker/shared";

export type Play = { readonly bid: number } | { readonly move: Move };

type Snapshot = StateSnapshotEvent["snapshot"];
/** What of a table a player goes by. */
export type Seen = Pick<Snapshot, "phase" | "turnId" | "currentPlayerIndex" | "viewerPlayerId" | "currentTrick" | "requiredNumber" | "hand"> & {
  readonly players: readonly { readonly playerId: string }[];
};

/**
 * What a player says next, the likeliest first; nothing while it is not their turn. The rules stay with the server: a
 * play it refuses is followed by the next one of the list, and is an answer of the table like any other.
 */
export function playsOf({ phase, turnId, players, currentPlayerIndex, viewerPlayerId, currentTrick, requiredNumber, hand }: Seen): readonly Play[] {
  if (turnId === undefined || players[currentPlayerIndex]?.playerId !== viewerPlayerId) return [];
  if (phase === "bidding") return [{ bid: 2 }];
  if (phase !== "playing") return [];
  if (currentTrick.length === 0) {
    return hand.flatMap((tile) => [{ move: { tile, declaredNumber: tile.side1 } }, { move: { tile } }]);
  }
  const isAsked = (tile: Move["tile"]): boolean => tile.side1 === requiredNumber || tile.side2 === requiredNumber;
  return [...hand.filter(isAsked), ...hand.filter((tile) => !isAsked(tile))].map((tile) => ({ move: { tile } }));
}
