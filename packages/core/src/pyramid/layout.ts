import type { Position } from "./types";

const ROWS = 7;

function layOut(): (readonly Position[])[] {
  const covers: (readonly Position[])[] = [];
  for (let row = 0; row < ROWS; row += 1) {
    for (let column = 0; column <= row; column += 1) {
      const below = covers.length + row + 1;
      covers.push(row === ROWS - 1 ? [] : [below, below + 1]);
    }
  }
  return covers;
}

/** By position: the two tiles that lie on the tile there. Nothing lies on the bottom row. */
export const COVERS: readonly (readonly Position[])[] = layOut();

/** Every position, from the top. */
export const POSITIONS: readonly Position[] = COVERS.map((_, at) => at);
