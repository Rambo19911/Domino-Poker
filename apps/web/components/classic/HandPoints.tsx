import { tileEquals, type DominoTile } from "@domino-poker/core";
import type { fives, Hand, Tile } from "@domino-poker/core/classic";
import { useEffect, type FocusEvent, type PointerEvent, type ReactNode } from "react";

import type { HandPlay } from "../../lib/classic/scene";
import type { TablePlaces } from "../../lib/classic/tableLayout";
import { bestPoints } from "../../lib/fives/choices";
import { sortedHand } from "./ClassicMySeat";

/** On a phone the mark of Lightning lies over its tile's right corner (`.classicPhone .chargeMark`): so much of the tile's width, 46, is left of it. */
const LEFT_OF_MARK = 31;

/** "+15" under each tile that can score now, over it on a phone: the most it can give. */
export function HandPoints({
  hand,
  laid,
  play: { playable, picked },
  charged,
  places: { hand: row, k },
  phone
}: {
  readonly hand: Hand;
  readonly laid: readonly fives.LaidTile[];
  readonly play: HandPlay;
  /** The player's own tile that Lightning has charged. */
  readonly charged: DominoTile | undefined;
  readonly places: TablePlaces;
  readonly phone: boolean;
}) {
  const { cx, y, tile, gap } = row;
  const left = cx - (hand.length * tile + (hand.length - 1) * gap) / 2;
  // A picked tile rises by 0.18 of its width (`.classicHandTile.picked`).
  const topOf = (one: Tile): number => (phone ? y - 13 * k - (picked !== null && tileEquals(picked, one) ? 0.18 * tile : 0) : y + 2 * tile + 5);
  const widthOf = (one: Tile): number => (phone && charged !== undefined && tileEquals(charged, one) ? LEFT_OF_MARK * k : tile);
  return sortedHand(hand).map((one, i) => {
    const best = playable.some((other) => tileEquals(other, one)) ? bestPoints(one, laid) : 0;
    if (best === 0) return null;
    return (
      <span key={`${one.side1}-${one.side2}`} className="fivesHandPoints" style={{ left: left + i * (tile + gap), top: topOf(one), width: widthOf(one), fontSize: phone ? 12 * k : 20 }} aria-hidden="true">
        +{best}
      </span>
    );
  });
}

/** The hand of a player who may look at a tile before playing it: tells which one the mouse or the keyboard is on. */
export function LookedHand({ hand, onLook, children }: { readonly hand: Hand; readonly onLook: (tile: Tile | null) => void; readonly children: ReactNode }) {
  // The hand goes at the round's end, from under the mouse too.
  useEffect(() => () => onLook(null), [onLook]);
  const over = (event: PointerEvent): void => {
    // A finger points at nothing: its tap plays or picks the tile.
    if (event.pointerType === "mouse") onLook(tileAt(event.target, hand));
  };
  const focused = (event: FocusEvent): void => {
    if (event.target.matches(":focus-visible")) onLook(tileAt(event.target, hand));
  };
  return (
    <div onPointerOver={over} onPointerLeave={() => onLook(null)} onFocus={focused} onBlur={() => onLook(null)}>
      {children}
    </div>
  );
}

function tileAt(target: EventTarget, hand: Hand): Tile | null {
  const name = (target as Element).closest(".classicHandTile")?.querySelector<HTMLElement>("[data-tile]")?.dataset.tile;
  return hand.find((one) => `${one.side1}-${one.side2}` === name) ?? null;
}
