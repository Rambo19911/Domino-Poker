import { fives, lineEnds, type Line, type Play } from "@domino-poker/core/classic";

/**
 * What a tap on a tile of the hand does, given the ways the tile can be played
 * now: nothing (it fits no end), play it (one way), or ask which end (more).
 * The single-player match and a room's table both decide here.
 */
export type TapOutcome<Way = Play> = { readonly kind: "none" } | { readonly kind: "play"; readonly play: Way } | { readonly kind: "choose" };

/**
 * When both open ends show the same number the two ways are the same play in
 * the game (only the drawing differs), so nothing is asked: the tile goes down
 * at once, the first way the engine lists (`legalPlays`: the left end). That is
 * the way the engine's `normal` and `hard` bots take among equals, the clock's
 * move for this very seat too (R13), so a seat's tile lies the same whoever put
 * it down.
 */
export function tapOutcome(plays: readonly Play[], line: Line): TapOutcome {
  const ends = lineEnds(line);
  return outcomeOf(ends !== null && ends.left === ends.right ? plays.slice(0, 1) : plays);
}

/** In All Fives ways are the same when they leave the same open ends, whatever the ends show before the play. */
export function fivesTapOutcome(plays: readonly fives.FivesPlay[], laid: readonly fives.LaidTile[]): TapOutcome<fives.FivesPlay> {
  return outcomeOf(fives.choicesOf(plays, laid));
}

/** `ways`: those that differ in the game. */
function outcomeOf<Way>([one, other]: readonly Way[]): TapOutcome<Way> {
  if (one === undefined) return { kind: "none" };
  return other === undefined ? { kind: "play", play: one } : { kind: "choose" };
}
