import { COVERS, POSITIONS } from "./layout";
import { goesAlone, pairError } from "./rules";
import type { Deal, Move, Pockets, Position } from "./types";

export interface Solution {
  /** The fewest parks the deal can be cleared with. */
  readonly par: number;
  /** One way with that many parks; there may be others. */
  readonly line: readonly Move[];
}

/** Positions as bits, so that a table seen before is found again by two numbers. */
type Tiles = number;

interface Table {
  readonly left: Tiles;
  readonly parked: Tiles;
}

/** The best way to the end from one table, move by move; `null` after the last one. */
interface Way {
  readonly parks: number;
  readonly first: { readonly move: Move; readonly rest: Way } | null;
}

/** What goes with what in one deal, by position. */
interface Matches {
  readonly alone: Tiles;
  readonly partners: readonly Tiles[];
}

const CLEARED: Way = { parks: 0, first: null };

function tilesOf(positions: readonly Position[]): Tiles {
  return positions.reduce((tiles, at) => tiles | (1 << at), 0);
}

const COVERING: readonly Tiles[] = COVERS.map(tilesOf);

function has(tiles: Tiles, at: Position): boolean {
  return (tiles & (1 << at)) !== 0;
}

function matchesOf(deal: Deal): Matches {
  return {
    alone: tilesOf(POSITIONS.filter((at) => goesAlone(deal, at))),
    partners: POSITIONS.map((at) =>
      tilesOf(POSITIONS.filter((other) => at !== other && pairError(deal, at, other) === null))
    )
  };
}

function freeOf(left: Tiles): Position[] {
  return POSITIONS.filter((at) => has(left, at) && (COVERING[at]! & left) === 0);
}

function pairsOf(usable: readonly Position[], { partners }: Matches): Move[] {
  return usable.flatMap((at) =>
    usable
      .filter((other) => at < other && has(partners[at]!, other))
      .map((other): Move => ({ kind: "pair", at, with: other }))
  );
}

/** Every move worth trying. A tile that goes alone is taken at once: that never costs anything. */
function movesOf({ left, parked }: Table, pockets: Pockets, matches: Matches): Move[] {
  const free = freeOf(left);
  const alone = free.find((at) => has(matches.alone, at));
  if (alone !== undefined) {
    return [{ kind: "alone", at: alone }];
  }
  const waiting = POSITIONS.filter((at) => has(parked, at));
  const parks = waiting.length < pockets ? free.map((at): Move => ({ kind: "park", at })) : [];
  return [...pairsOf([...free, ...waiting], matches), ...parks];
}

function after({ left, parked }: Table, move: Move): Table {
  const gone = tilesOf(move.kind === "pair" ? [move.at, move.with] : [move.at]);
  return { left: left & ~gone, parked: move.kind === "park" ? parked | gone : parked & ~gone };
}

function wayWith(move: Move, rest: Way | null): Way | null {
  return rest && { parks: rest.parks + (move.kind === "park" ? 1 : 0), first: { move, rest } };
}

function fewestParks(ways: readonly (Way | null)[]): Way | null {
  return ways.reduce((best, way) => (way !== null && (best === null || way.parks < best.parks) ? way : best), null);
}

/** Tries every way, each table once. `null`: the deal can not be cleared with that many pockets. */
export function solve(deal: Deal, pockets: Pockets): Solution | null {
  const matches = matchesOf(deal);
  const seen = new Map<string, Way | null>();

  function bestFrom(table: Table): Way | null {
    if (table.left === 0 && table.parked === 0) {
      return CLEARED;
    }
    const key = `${table.left} ${table.parked}`;
    const known = seen.get(key);
    if (known !== undefined) {
      return known;
    }
    const ways = movesOf(table, pockets, matches).map((move) => wayWith(move, bestFrom(after(table, move))));
    const best = fewestParks(ways);
    seen.set(key, best);
    return best;
  }

  const way = bestFrom({ left: tilesOf(POSITIONS), parked: 0 });
  return way && { par: way.parks, line: movesAlong(way) };
}

function movesAlong(way: Way): Move[] {
  const line: Move[] = [];
  for (let step = way.first; step !== null; step = step.rest.first) {
    line.push(step.move);
  }
  return line;
}
