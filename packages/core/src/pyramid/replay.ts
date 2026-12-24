import { tileTotalValue } from "../dominoTile";
import { COVERS, POSITIONS } from "./layout";
import { parseMove } from "./moves";
import type { Deal, Move, MoveError, Pockets, Position, PyramidPosition, Replay, Status } from "./types";

/** What the moves change; the rest of a position follows from it. */
type Table = Pick<PyramidPosition, "left" | "slots" | "parks">;

function pipsAt(deal: Deal, at: Position): number {
  const tile = deal[at];
  if (tile === undefined) {
    throw new Error(`The deal has no tile at position ${at}.`);
  }
  return tileTotalValue(tile);
}

/** 0-0 and 6-6: they leave by themselves, never in a pair and never through a pocket. */
function goesAlone(deal: Deal, at: Position): boolean {
  return [0, 12].includes(pipsAt(deal, at));
}

function isFree(left: readonly Position[], at: Position): boolean {
  return left.includes(at) && !COVERS[at]?.some((above) => left.includes(above));
}

function parked(table: Table): Position[] {
  return table.slots.filter((at) => at !== null);
}

function isCleared(table: Table): boolean {
  return table.left.length === 0 && parked(table).length === 0;
}

function reachError(table: Table, at: Position): MoveError | null {
  if (table.slots.includes(at) || isFree(table.left, at)) {
    return null;
  }
  return table.left.includes(at) ? "covered" : "not_here";
}

function pairError(deal: Deal, at: Position, other: Position): MoveError | null {
  if (goesAlone(deal, at) || goesAlone(deal, other)) {
    return "goes_alone";
  }
  return pipsAt(deal, at) + pipsAt(deal, other) === 12 ? null : "not_twelve";
}

function parkError(deal: Deal, table: Table, at: Position): MoveError | null {
  if (table.slots.includes(at)) {
    return "already_parked";
  }
  if (goesAlone(deal, at)) {
    return "goes_alone";
  }
  return table.slots.includes(null) ? null : "pockets_full";
}

function kindError(deal: Deal, table: Table, move: Move): MoveError | null {
  switch (move.kind) {
    case "alone":
      return goesAlone(deal, move.at) ? null : "not_alone";
    case "park":
      return parkError(deal, table, move.at);
    case "pair":
      return pairError(deal, move.at, move.with);
  }
}

function moveError(deal: Deal, table: Table, move: Move): MoveError | null {
  if (isCleared(table)) {
    return "over";
  }
  return (
    reachError(table, move.at) ??
    (move.kind === "pair" ? reachError(table, move.with) : null) ??
    kindError(deal, table, move)
  );
}

function without(table: Table, gone: readonly Position[]): Table {
  return {
    left: table.left.filter((at) => !gone.includes(at)),
    slots: table.slots.map((at) => (at !== null && gone.includes(at) ? null : at)),
    parks: table.parks
  };
}

function park(table: Table, at: Position): Table {
  const { left, slots, parks } = without(table, [at]);
  const empty = slots.indexOf(null);
  return { left, slots: slots.map((kept, slot) => (slot === empty ? at : kept)), parks: parks + 1 };
}

/** The table after one move, or why the move is not allowed. */
function step(deal: Deal, table: Table, text: string): Table | MoveError {
  const move = parseMove(text);
  if (move === null) {
    return "bad_move";
  }
  const error = moveError(deal, table, move);
  if (error !== null) {
    return error;
  }
  return move.kind === "park"
    ? park(table, move.at)
    : without(table, move.kind === "pair" ? [move.at, move.with] : [move.at]);
}

function hasMove(deal: Deal, table: Table, free: readonly Position[]): boolean {
  const usable = [...free, ...parked(table)];
  return (
    free.some((at) => goesAlone(deal, at) || table.slots.includes(null)) ||
    usable.some((at) => usable.some((other) => at !== other && pairError(deal, at, other) === null))
  );
}

function statusOf(deal: Deal, table: Table, free: readonly Position[]): Status {
  if (isCleared(table)) {
    return "cleared";
  }
  return hasMove(deal, table, free) ? "playing" : "stuck";
}

function positionOf(deal: Deal, table: Table): PyramidPosition {
  const free = table.left.filter((at) => isFree(table.left, at));
  return { ...table, free, status: statusOf(deal, table, free) };
}

/** Plays moves, as text, from the full pyramid. Stops at the first one that is not allowed. */
export function replay(deal: Deal, pockets: Pockets, moves: readonly string[]): Replay {
  let table: Table = { left: POSITIONS, slots: Array.from({ length: pockets }, () => null), parks: 0 };
  for (const [at, text] of moves.entries()) {
    const next = step(deal, table, text);
    if (typeof next === "string") {
      return { position: positionOf(deal, table), error: { at, code: next } };
    }
    table = next;
  }
  return { position: positionOf(deal, table), error: null };
}
