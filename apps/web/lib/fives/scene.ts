import { fives } from "@domino-poker/core/classic";

import type { SeatsView, TableScene } from "../classic/scene";

/** What the table draws of an All Fives match: Classic's scene, with the tiles in the order they were played in place of a line. */

export interface FivesView extends SeatsView {
  /** Each tile's `seat` is the table's own, as every seat here. */
  readonly laid: readonly fives.LaidTile[];
}

export type FivesScene = TableScene<FivesView>;

/** The mark under the tiles: the game's emblem without the tiles in it, so that nobody takes them for played ones. */
export const FIVES_TABLE_EMBLEM_SRC = "/assets/images/all-fives-table.webp";

export function isFives(scene: TableScene | FivesScene): scene is FivesScene {
  return "laid" in scene.view;
}

/** An open end as the table writes it. */
export interface ShownEnd {
  readonly arm: fives.Arm;
  /** What it adds to the sum; `null`: a side arm with no tile yet, which counts nothing. */
  readonly counts: number | null;
}

/** The numbers add up to the sum of the table (`fives.sumOf`). */
export function shownEnds(laid: readonly fives.LaidTile[]): readonly ShownEnd[] {
  const ends = fives.openEnds(laid);
  // A tile alone counts its pips once, a double too, so each of its halves shows its own.
  const alone = laid.length === 1;
  return fives.ARMS.flatMap((arm) => {
    const end = ends[arm];
    if (end === undefined) return [];
    const isBare = (arm === "up" || arm === "down") && !laid.some((one) => one.arm === arm);
    return [{ arm, counts: isBare ? null : alone ? end.pip : end.counts }];
  });
}

/** The sum of the open ends as an addition: the numbers written at them. */
export function sumParts(laid: readonly fives.LaidTile[]): readonly number[] {
  return shownEnds(laid).flatMap(({ counts }) => (counts === null ? [] : [counts]));
}
