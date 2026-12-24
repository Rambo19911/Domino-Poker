import { moveText, replay, solve, type Deal, type Pockets } from "../../src/pyramid";

/** The golden file names a tile by its two sides, "2-5". */
export function dealOf(keys: readonly string[]): Deal {
  return keys.map((key) => ({ side1: Number(key[0]), side2: Number(key[2]) }));
}

/** The solver's par, and what its line does when it is played. */
export function playSolution(deal: Deal, pockets: Pockets) {
  const solved = solve(deal, pockets);
  const { position, error } = replay(deal, pockets, solved?.line.map(moveText) ?? []);
  return { par: solved?.par ?? null, status: position.status, parks: position.parks, error };
}
