import { lineEnds, type Line, type Play } from "@domino-poker/core/classic";

/**
 * What a tap on a tile of the hand does, given the ways the tile can be played
 * now: nothing (it fits no end), play it (one way), or ask which end (two).
 * When both open ends show the same number the two ways are the same play in
 * the game (only the drawing differs), so nothing is asked: the tile goes down
 * at once, the first way the engine lists (`legalPlays`: the left end). That is
 * the way the engine's `normal` and `hard` bots take among equals, the clock's
 * move for this very seat too (R13), so a seat's tile lies the same whoever put
 * it down. The single-player match and a room's table both decide here.
 */
export type TapOutcome = { readonly kind: "none" } | { readonly kind: "play"; readonly play: Play } | { readonly kind: "choose" };

export function tapOutcome(plays: readonly Play[], line: Line): TapOutcome {
  const [one, other] = plays;
  if (one === undefined) return { kind: "none" };
  if (other === undefined) return { kind: "play", play: one };
  const ends = lineEnds(line);
  return ends !== null && ends.left === ends.right ? { kind: "play", play: one } : { kind: "choose" };
}
