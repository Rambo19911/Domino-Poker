import type { DominoTile } from "@domino-poker/core";
import { tileKey } from "@domino-poker/core";
import type { PublicLoadout } from "@domino-poker/shared";
import { useState } from "react";

import type { AppStrings } from "../../lib/i18n";
import type { Turn } from "../../lib/crystal/frozenCrest";
import type { ShownEye } from "../../lib/eye/useShownEye";
import { goneBack, type Eyed, type HandInView } from "../../lib/eye/view";
import type { VisualSeat } from "../../lib/mp/gameTableView";
import { HAND_ROWS, placeInRow } from "../../lib/mp/handRow";
import { isFrozenCrest } from "../../lib/store/shopArt";
import { useWornCrest } from "../../lib/teams/useWornCrest";
import { FrozenHand } from "../crystal/FrozenHand";
import { HiddenTile } from "../DominoTileView";
import { EyedTile } from "./EyeTiles";
import { OpenTile } from "./LightningTiles";

export const HAND_SIZE = 7;

/** How a hand lies, as its own player holds it. */
export const TURNS: Readonly<Record<VisualSeat, Turn>> = { 0: 0, 1: 90, 2: 0, 3: -90 };

/**
 * The hand of a player who is not the viewer: how many tiles it has, those that Lightning turned up, and those that somebody
 * has open with Crystal Eye. Nothing else drawn here may tell which tiles they are, and the open ones lie beside the avatar
 * so as not to tell where in the hand they were: first what Lightning has turned up, then what this page may know by the Eye,
 * then the backs with an eye on them.
 */
export function OtherHand({ labels, name, seat, count, open, eyed = NONE, touched, say = null, look, isTurn }: {
  readonly labels: Pick<AppStrings, "localeCode">;
  readonly name: string;
  readonly seat: VisualSeat;
  readonly count: number;
  readonly open: readonly DominoTile[];
  readonly eyed?: readonly Eyed[];
  /** Which of its backs this page has pressed itself. */
  readonly touched?: number | undefined;
  readonly say?: ShownEye["say"];
  readonly look: PublicLoadout | undefined;
  readonly isTurn: boolean;
}) {
  const row = HAND_ROWS[seat];
  const isLying = row.down !== 0;
  const crest = useWornCrest(look)?.code;
  const isStone = isFrozenCrest(look?.back);
  const all = Math.min(count, HAND_SIZE);
  const seen = eyed.filter(({ tile }) => tile !== null).length;
  const eyedBacks = eyed.length - seen;
  const backs = Math.max(0, all - open.length - seen);
  const gone = useGoneBack({ seen, eyedBacks, backs }, touched, row.right < 0);
  // A stone lies under the signs as a whole; of any other hand each back with an eye brings its own.
  const plain = isStone ? backs : Math.max(0, backs - eyedBacks);
  // From left to right and from top to bottom, whichever end the avatar is at.
  const spots = Array.from({ length: plain }, (_, index) => placeInRow(row, seat < 2 ? all - plain + index : all - 1 - index));
  return (
    <>
      {open.map((tile, nth) => (
        <OpenTile key={tileKey(tile)} labels={labels} name={name} tile={tile} look={look} lying={isLying} style={placeInRow(row, nth)} />
      ))}
      {isStone ? (
        <FrozenHand spots={spots} turn={TURNS[seat]} crest={crest} isTurn={isTurn} gone={gone} />
      ) : (
        spots.map((spot, index) => <HiddenTile key={index} orientation={isLying ? "horizontal" : "vertical"} back={look?.back} style={spot} />)
      )}
      {eyed.map((one, nth) => (
        <EyedTile key={one.name} one={one} name={name} say={say} look={look} row={seat} isLying={isLying} isInStone={isStone && one.tile === null} style={placeInRow(row, open.length + nth)} />
      ))}
    </>
  );
}

const NONE: readonly Eyed[] = [];

/** Which of its backs has left the hand last, counted from its left end, where this page may know. `isFromRight`: the avatar is at the other end. */
function useGoneBack(now: HandInView, touched: number | undefined, isFromRight: boolean): number | undefined {
  const [last, setLast] = useState<{ readonly hand: HandInView; readonly gone: number | undefined }>({ hand: now, gone: undefined });
  const { hand } = last;
  if (hand.seen !== now.seen || hand.eyedBacks !== now.eyedBacks || hand.backs !== now.backs) {
    const gone = goneBack(hand, now, touched);
    setLast({ hand: now, gone: gone !== undefined && isFromRight ? hand.backs - 1 - gone : gone });
  }
  return last.gone;
}
