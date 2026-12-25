import type { PLACE_SOUNDS, TableSound } from "./effectFiles";
import type { SlamCue } from "../slam/player";
import type { TableMoment } from "./tableMoment";

/** The sound of each thing that a table's effects tell the moment of. */
export const CUE_SOUND: Readonly<Record<SlamCue["cue"], TableSound>> = {
  deal: "deal",
  landed: "tilePlaced",
  trickEnd: "trickComplete",
  roundEnd: "roundWin",
  win: "matchWin"
};

export type ScoreSound = (typeof PLACE_SOUNDS.fives)[number];

/** How much the points of a play in All Fives are made of, seen and heard: 5 and 10, 15 and 20, or more. */
export function scoreSize(points: number): 1 | 2 | 3 {
  if (points >= 25) return 3;
  return points >= 15 ? 2 : 1;
}

/** So many tiles at once are a whole go round the table: the screen missed it, and nobody waits for its sounds. */
const MISSED_TILES = 4;

/**
 * The sounds from one moment of a table to the next, in the order they are heard.
 * The one rule of all five tables. `before` is `null` at the first moment seen:
 * silent, unless the match is seen from its start.
 */
export function soundsBetween(before: TableMoment | null, after: TableMoment): readonly (TableSound | "bidClick")[] {
  if (before === null) return after.fromStart ? ["deal"] : [];
  if (dealtAnew(before, after)) return ["deal"];
  if (after.round !== before.round || after.tiles - before.tiles >= MISSED_TILES) return [];
  return [
    ...(after.tiles > before.tiles ? (["tilePlaced"] as const) : []),
    ...(after.tricks > before.tricks ? (["trickComplete"] as const) : []),
    ...(after.over !== null && after.over !== before.over ? ([after.over === "match" ? "matchWin" : "roundWin"] as const) : []),
    ...(lastSecond(after.countdown, before.countdown) ? (["bidClick"] as const) : [])
  ];
}

/** The sound of the points that the tile just played has scored in All Fives; `null` for none, and for a tile that has no sound itself. */
export function scoreSound(before: TableMoment | null, after: TableMoment): ScoreSound | null {
  const { points = 0 } = after;
  return points > 0 && soundsBetween(before, after).includes("tilePlaced") ? `fivesScore${scoreSize(points)}` : null;
}

/** Another round, or another match in the same round, with nothing played in it yet. */
function dealtAnew(before: TableMoment, after: TableMoment): boolean {
  return after.round > 0 && after.tiles === 0 && (after.round !== before.round || before.tiles > 0);
}

function lastSecond(countdown: number | null, before: number | null): boolean {
  return countdown !== null && countdown <= 3 && countdown > 0 && countdown !== before;
}
