import type { DominoTile, RevealedTile } from "@domino-poker/core";
import type { Seat } from "@domino-poker/core/classic";
import type { PublicLoadout } from "@domino-poker/shared";

import type { VisualSeat } from "../mp/gameTableView";
import type { Eyed, EyeView } from "./view";

/** Another player at the table. */
export interface OtherPlayer {
  readonly seat: Seat;
  /** Where they sit as this page draws the table. */
  readonly side: VisualSeat;
  readonly name: string;
  readonly look: PublicLoadout | undefined;
  /** How many tiles they hold. */
  readonly count: number;
}

/** A hand that has tiles to open. */
export interface EyeHand extends OtherPlayer {
  /** How many: a press names one of them by its number, from 0. */
  readonly backs: number;
  /** Which place of its row the first of them has: before it, beside the avatar, lie the open ones. */
  readonly from: number;
}

const at = <One extends { readonly seat: number }>(seat: number, all: readonly One[]): readonly One[] => all.filter((one) => one.seat === seat);

/**
 * What of the others may be opened by the player of this page. `revealed` and `eye` are what the page was told, and say how
 * many backs there are; `shown` and `eyed` are what the table shows by now, and say where those lie.
 */
export function eyeHands(others: readonly OtherPlayer[], { revealed = [], eye, shown, eyed }: {
  readonly revealed: readonly RevealedTile[] | undefined;
  readonly eye: EyeView | undefined;
  readonly shown: readonly { readonly seat: number; readonly tile: DominoTile }[];
  readonly eyed: readonly Eyed[];
}): readonly EyeHand[] {
  return others
    .map((one) => ({
      ...one,
      backs: one.count - at(one.seat, revealed).length - at(one.seat, eye?.eyeTiles ?? []).length,
      from: at(one.seat, shown).length + at(one.seat, eyed).filter(({ tile }) => tile !== null).length
    }))
    .filter(({ backs }) => backs > 0);
}
