import { lineEnds, type Line, type Play } from "@domino-poker/core/classic";

/**
 * What a tap on a tile of the hand does, given the ways the tile can be played
 * now: nothing (it fits no end), play it (one way), or ask which end (two).
 * When both open ends show the same number the two ways are the same play in
 * the game (only the drawing differs), so it goes down at once, at the right
 * end, where the line reads on. The single-player match and a room's table
 * both decide here.
 */
export type TapOutcome = { readonly kind: "none" } | { readonly kind: "play"; readonly play: Play } | { readonly kind: "choose" };

export function tapOutcome(plays: readonly Play[], line: Line): TapOutcome {
  const [one, other] = plays;
  if (one === undefined) return { kind: "none" };
  if (other === undefined) return { kind: "play", play: one };
  const ends = lineEnds(line);
  if (ends !== null && ends.left === ends.right) {
    return { kind: "play", play: plays.find((play) => play.end === "right") ?? one };
  }
  return { kind: "choose" };
}
