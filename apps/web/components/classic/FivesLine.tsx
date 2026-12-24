import type { fives } from "@domino-poker/core/classic";
import { useMemo } from "react";

import type { LineBox, Spot } from "../../lib/classic/layoutLine";
import type { Four, SeatLook } from "../../lib/classic/scene";
import type { TilePlace } from "../../lib/fives/choices";
import { endAt, layoutFives } from "../../lib/fives/layoutFives";
import { shownEnds, type FivesView } from "../../lib/fives/scene";
import type { FivesTexts } from "../../lib/fives/texts";
import { LaidTiles } from "./ClassicLine";

/** A number at an end or in a place, in tiles' widths. */
const NUMBER = 0.62;
/** "+20" in a place that stands, which is only one tile wide. */
const NARROW_NUMBER = 0.44;

/**
 * All Fives' line with its up to four arms. While the round is played, each open end has the
 * number it counts where the next tile would lie, or, for a tile looked at, what it would make there.
 */
export function FivesLine({
  view: { laid, open },
  box,
  seats,
  tilePlaces,
  choosing,
  onEnd,
  t
}: {
  readonly view: FivesView;
  readonly box: LineBox;
  readonly seats: Four<SeatLook>;
  /** Where the tile looked at can go; none when none is. */
  readonly tilePlaces: readonly TilePlace[];
  /** The tile is picked and waits for its place; else it is only pointed at. */
  readonly choosing: boolean;
  readonly onEnd: (arm: fives.Arm) => void;
  readonly t: FivesTexts;
}) {
  const layout = useMemo(() => layoutFives(laid, box), [laid, box]);
  const { tile, slots } = layout;
  const free = open ? [] : shownEnds(laid).filter(({ arm }) => !tilePlaces.some((place) => place.arm === arm));
  return (
    <LaidTiles layout={layout} seats={seats} last={laid.length - 1}>
      {free.map(({ arm, counts }) => {
        const { x, y } = endAt(layout, laid, arm);
        return (
          <span key={arm} className={counts === null ? "fivesEnd bare" : "fivesEnd"} data-arm={arm} style={{ left: x, top: y, fontSize: tile * NUMBER }} aria-hidden="true">
            {counts}
          </span>
        );
      })}
      {tilePlaces.map((place) => (
        <Place key={place.arm} place={place} spot={slots[place.arm]!} tile={tile} onChoose={choosing ? () => onEnd(place.arm) : null} t={t} />
      ))}
    </LaidTiles>
  );
}

/** A place for the tile looked at: "+15" where it scores, "= 26", the new sum, where not. `onChoose`: `null` while there is nothing to choose. */
function Place({ place: { arm, sum, points }, spot, tile, onChoose, t }: { readonly place: TilePlace; readonly spot: Spot; readonly tile: number; readonly onChoose: (() => void) | null; readonly t: FivesTexts }) {
  const scores = points > 0;
  const [width, height] = spot.lying ? [2 * tile, tile] : [tile, 2 * tile];
  const shared = {
    className: `classicSlot fivesSlot${scores ? " scores" : ""}`,
    "data-arm": arm,
    style: { left: spot.cx - width / 2, top: spot.cy - height / 2, width, height, fontSize: tile * (points >= 10 && !spot.lying ? NARROW_NUMBER : NUMBER) }
  };
  const words = <span>{scores ? `+${points}` : `= ${sum}`}</span>;
  if (onChoose === null) {
    return (
      <span {...shared} aria-hidden="true">
        {words}
      </span>
    );
  }
  return (
    <button type="button" {...shared} aria-label={scores ? t("placeForPoints", { count: points }) : t("placeMakes", { sum })} onClick={onChoose}>
      {words}
    </button>
  );
}
