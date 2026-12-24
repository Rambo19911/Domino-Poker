import { fives, type Seat } from "@domino-poker/core/classic";

import { verdictOf, type SeatsView, type TableScene, type Verdict } from "../classic/scene";

/** What the table draws of an All Fives match: Classic's scene, with the tiles in the order they were played in place of a line. */

export interface FivesView extends SeatsView {
  /** Each tile's `seat` is the table's own, as every seat here. */
  readonly laid: readonly fives.LaidTile[];
}

/**
 * How the round ended. `target`: a play reached the match's target, so the hands do not count:
 * the gain is the play's own, and `addends` are the ends that made it.
 */
export type FivesVerdict = Verdict | (Omit<Extract<Verdict, { kind: "out" | "blocked" }>, "kind"> & { readonly kind: "target" });

/** A finished round: what each seat got in all of it, and who won it. */
export type FivesRound = Pick<fives.FivesGain, "round" | "points" | "seat">;

export interface FivesScene extends Omit<TableScene<FivesView>, "verdict" | "history"> {
  readonly verdict: FivesVerdict | null;
  readonly history: readonly FivesRound[];
}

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

/** A round's result as the table tells it. */
export function fivesVerdictOf(result: fives.FivesRoundResult): FivesVerdict {
  // The pips of the hands are told as Classic tells them; the line it asks for is not in what it tells.
  const line = { tiles: [], first: 0 };
  if (result.kind !== "target") return verdictOf({ ...result, line });
  const { hands, winner, laid } = result;
  const { pips } = verdictOf({ kind: "out", winner, gain: 0, hands, line });
  return { kind: "target", winner, gain: fives.playPoints(fives.sumOf(laid)), pips, addends: sumParts(laid) };
}

/** What the seats and the large number show of a round's end: whoever reached the target won it as one who goes out does. */
export function gainVerdict(verdict: FivesVerdict | null): Verdict | null {
  return verdict?.kind === "target" ? { ...verdict, kind: "out" } : verdict;
}

/** A play that scored: the ends as they were after it, and the points, which are their sum. */
export interface ScoredPlay {
  readonly seat: Seat;
  readonly ends: readonly number[];
  readonly points: number;
}

/** The plays of a round that scored, the newest first. */
export function scoredPlays(laid: readonly fives.LaidTile[]): readonly ScoredPlay[] {
  return laid
    .flatMap(({ seat }, nth) => {
      const table = laid.slice(0, nth + 1);
      const points = fives.playPoints(fives.sumOf(table));
      return points === 0 ? [] : [{ seat, ends: sumParts(table), points }];
    })
    .reverse();
}
