import type { DominoTile } from "@domino-poker/core";
import { tileKey } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";

import type { AppStrings } from "../../lib/i18n";
import type { VisualSeat } from "../../lib/mp/gameTableView";
import { HiddenTile } from "../DominoTileView";
import { OpenTile } from "./LightningTiles";

export const HAND_SIZE = 7;

/** Where the tiles of a hand lie on the computer's table: the first beside its player's avatar, and how far the next one is. */
const ROWS: Readonly<Record<VisualSeat, { readonly left: number; readonly top: number; readonly right: number; readonly down: number }>> = {
  0: { left: 493, top: 824, right: 90, down: 0 },
  1: { left: 80, top: 359, right: 0, down: 88 },
  2: { left: 778, top: 119, right: -89, down: 0 },
  3: { left: 1120, top: 648, right: 0, down: -88 }
};

/**
 * The hand of a player who is not the viewer: how many tiles it has, and those that
 * Lightning turned up. Nothing else drawn here may tell which tiles they are, and the
 * open ones lie beside the avatar so as not to tell where in the hand they were.
 */
export function OtherHand({ labels, name, seat, count, open, look }: {
  readonly labels: Pick<AppStrings, "localeCode">;
  readonly name: string;
  readonly seat: VisualSeat;
  readonly count: number;
  readonly open: readonly DominoTile[];
  readonly look: PublicLoadout | undefined;
}) {
  const row = ROWS[seat];
  const placeOf = (nth: number) => ({ left: row.left + nth * row.right, top: row.top + nth * row.down });
  const isLying = row.down !== 0;
  const all = Math.min(count, HAND_SIZE);
  const hidden = Math.max(0, all - open.length);
  return (
    <>
      {open.map((tile, nth) => (
        <OpenTile key={tileKey(tile)} labels={labels} name={name} tile={tile} look={look} lying={isLying} style={placeOf(nth)} />
      ))}
      {Array.from({ length: hidden }, (_, index) => (
        // From left to right and from top to bottom, whichever end the avatar is at.
        <HiddenTile key={index} orientation={isLying ? "horizontal" : "vertical"} back={look?.back} style={placeOf(seat < 2 ? open.length + index : all - 1 - index)} />
      ))}
    </>
  );
}
