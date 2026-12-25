import type { fives } from "@domino-poker/core/classic";
import { useMemo } from "react";

import type { LineBox, Spot } from "../../lib/classic/layoutLine";
import type { Four, SeatLook } from "../../lib/classic/scene";
import type { TilePlace } from "../../lib/fives/choices";
import { endAt, layoutFives, type FivesLayout } from "../../lib/fives/layoutFives";
import { shownEnds, type FivesView, type ShownEnd } from "../../lib/fives/scene";
import type { FivesTexts } from "../../lib/fives/texts";
import { LaidTiles } from "./ClassicLine";
import { ScoreBurst, useLanded } from "./ScoreBurst";

/** A number at an end or in a place, in tiles' widths. */
const NUMBER = 0.62;
/** "+20" or "= 17" in a place that stands, which is only one tile wide. */
const NARROW_NUMBER = 0.44;

/**
 * All Fives' line with its up to four arms. While the round is played, each open end has the
 * number it counts where the next tile would lie, or, for a tile looked at, what it would make there.
 * What a tile brings about, the new numbers and its points, is shown once it has hit the table.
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
  const { down, points } = useLanded(laid);
  const ends = shownEnds(down);
  // The number of the arm that a tile is on its way to would lie on that tile.
  const landing = laid[down.length]?.arm;
  const free = open ? [] : ends.filter(({ arm }) => arm !== landing && !tilePlaces.some((place) => place.arm === arm));
  return (
    <LaidTiles layout={layout} seats={seats} last={laid.length - 1}>
      <EndNumbers ends={free} laid={laid} layout={layout} litBy={points > 0 ? down.length : null} />
      {tilePlaces.map((place) => (
        <Place key={place.arm} place={place} spot={slots[place.arm]!} tile={tile} onChoose={choosing ? () => onEnd(place.arm) : null} t={t} />
      ))}
      <div className="fivesScores" role="status">
        {points === 0 ? null : <ScoreBurst key={down.length} points={points} tile={tile} spot={layout.spots[down.length - 1]!} ends={ends.flatMap(({ arm, counts }) => (counts === null ? [] : [endAt(layout, laid, arm)]))} box={box} />}
      </div>
    </LaidTiles>
  );
}

/** What each open end counts, where the next tile would lie. `litBy`: so many tiles are down, and the newest has scored by these ends; `null` when it has not. */
function EndNumbers({ ends, laid, layout, litBy }: { readonly ends: readonly ShownEnd[]; readonly laid: readonly fives.LaidTile[]; readonly layout: FivesLayout; readonly litBy: number | null }) {
  return ends.map(({ arm, counts }) => {
    const { x, y } = endAt(layout, laid, arm);
    const look = counts === null ? " bare" : litBy === null ? "" : " lit";
    // With a tile more on its arm it is a new number: it stands behind that tile at once, and does not glide over it. A light begins anew too.
    const key = `${arm} ${laid.filter((one) => one.arm === arm).length} ${look === " lit" ? litBy : ""}`;
    return (
      <span key={key} className={`fivesEnd${look}`} data-arm={arm} style={{ left: x, top: y, fontSize: layout.tile * NUMBER }} aria-hidden="true">
        {counts}
      </span>
    );
  });
}

/** A place for the tile looked at: "+15" where it scores, "= 26", the new sum, where not. `onChoose`: `null` while there is nothing to choose. */
function Place({ place: { arm, sum, points }, spot, tile, onChoose, t }: { readonly place: TilePlace; readonly spot: Spot; readonly tile: number; readonly onChoose: (() => void) | null; readonly t: FivesTexts }) {
  const scores = points > 0;
  const [width, height] = spot.lying ? [2 * tile, tile] : [tile, 2 * tile];
  const shared = {
    className: `classicSlot fivesSlot${scores ? " scores" : ""}`,
    "data-arm": arm,
    style: { left: spot.cx - width / 2, top: spot.cy - height / 2, width, height, fontSize: tile * (Math.max(points, sum) >= 10 && !spot.lying ? NARROW_NUMBER : NUMBER) }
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
