import { POSITIONS } from "./layout";
import type { Move, Position } from "./types";

const SINGLE = /^([tp])(\d{1,2})$/;
const PAIR = /^m(\d{1,2})\+(\d{1,2})$/;

function parsePosition(digits: string | undefined): Position | undefined {
  return POSITIONS.find((at) => at === Number(digits));
}

function parseSingle(letter: string | undefined, digits: string | undefined): Move | null {
  const at = parsePosition(digits);
  return at === undefined ? null : { kind: letter === "t" ? "alone" : "park", at };
}

function parsePair(first: string | undefined, second: string | undefined): Move | null {
  const at = parsePosition(first);
  const other = parsePosition(second);
  return at === undefined || other === undefined || at === other ? null : { kind: "pair", at, with: other };
}

/** Reads `t21` (alone), `p22` (park) or `m21+25` (pair, in either order); `null` if it is no move. */
export function parseMove(text: string): Move | null {
  const single = SINGLE.exec(text);
  if (single) {
    return parseSingle(single[1], single[2]);
  }
  const pair = PAIR.exec(text);
  return pair && parsePair(pair[1], pair[2]);
}

/** The text `parseMove` reads. */
export function moveText(move: Move): string {
  switch (move.kind) {
    case "alone":
      return `t${move.at}`;
    case "park":
      return `p${move.at}`;
    case "pair":
      return `m${move.at}+${move.with}`;
  }
}
