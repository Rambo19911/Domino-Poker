import type { HintId } from "../../classic/tutorial/hints";

/**
 * The first game's hints, English (`lib/classic/tutorial`). This file defines the
 * keys: a text for each hint and one for the way out. Every other language has
 * the same keys with the same placeholders.
 *
 * A hint is one or two short sentences in plain words, read in a few seconds
 * beside a table that goes on, and true to the rules (`CLASSIC_CONFIG`).
 *
 * - `{seconds}` is the turn's time and `{target}` the match's points: filled by
 *   the code, never typed.
 * - No hint says "your turn": the table's own pill is found by those words.
 */
export const en = {
  play: "Tap a lit tile to play it: one of its numbers matches an end of the line.",
  chooseEnd: "This tile fits both ends of the line. Tap the end where it should go.",
  clock: "A turn lasts {seconds} seconds. After that, the game plays a tile for you.",
  pass: "None of your tiles fits, so the game passes for you. There is no pile to draw from.",
  roundWon: "Whoever plays their last tile wins the round and scores the dots left in the other hands.",
  blocked: "When nobody can play, the hand with the fewest dots wins the round. A tie scores nothing.",
  target: "Points add up from round to round. The first to reach {target} wins the game.",
  skip: "Skip tutorial"
} as const satisfies Record<HintId | "skip", string>;
