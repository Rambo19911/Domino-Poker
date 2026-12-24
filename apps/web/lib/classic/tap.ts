import { tileEquals } from "@domino-poker/core";
import { fives, legalPlays, lineEnds, type Line, type Play, type PlayingPhase, type Seat, type Tile } from "@domino-poker/core/classic";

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

/** A round in play, of either game. */
export type RoundInPlay = PlayingPhase | fives.FivesPlayingPhase;

/** The seat's tiles that can be played now. */
export function playableOf(round: RoundInPlay, seat: Seat): readonly Tile[] {
  return round.hands[seat].filter((tile) => tapOn(round, seat, tile).kind !== "none");
}

/** What a tap on this tile of the seat's hand does; nothing where the hand has no such tile. */
export function tapOn(round: RoundInPlay, seat: Seat, tile: Tile): TapOutcome<fives.FivesPlay> {
  const held = round.hands[seat].filter((one) => tileEquals(one, tile));
  return "laid" in round ? fivesTapOutcome(fives.legalPlays(held, round.laid), round.laid) : tapOutcome(legalPlays(held, round.line), round.line);
}

/** `ways`: those that differ in the game. */
function outcomeOf<Way>([one, other]: readonly Way[]): TapOutcome<Way> {
  if (one === undefined) return { kind: "none" };
  return other === undefined ? { kind: "play", play: one } : { kind: "choose" };
}
