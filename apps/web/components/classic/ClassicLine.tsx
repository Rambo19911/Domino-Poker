import { useMemo, type ReactNode } from "react";
import type { End } from "@domino-poker/core/classic";

import { layoutLine, type LineBox, type Spot, type TileSpot } from "../../lib/classic/layoutLine";
import type { Four, SeatLook, TableView } from "../../lib/classic/scene";
import type { ClassicTexts } from "../../lib/classic/texts";
import { ClassicTile } from "./ClassicTile";

/** Where a spot's tile is drawn: its top-left corner and size. */
function corner(spot: Spot, tile: number) {
  return { left: spot.cx - (spot.lying ? tile : tile / 2), top: spot.cy - (spot.lying ? tile / 2 : tile), fontSize: tile };
}

/**
 * The tiles that lie on the table, of either game, and what stands at their ends
 * (`children`). A tile keeps its element as the line grows, so when the tiles get
 * smaller they move to their new places instead of being drawn anew; the tile played
 * last is lit. Each is made of what the player who played it chose.
 */
export function LaidTiles({
  layout: { tile, spots },
  seats,
  last,
  children
}: {
  readonly layout: { readonly tile: number; readonly spots: readonly TileSpot[] };
  readonly seats: Four<SeatLook>;
  /** Index in `spots` of the tile to light. */
  readonly last: number | null;
  readonly children: ReactNode;
}) {
  return (
    <div className="classicLine" data-tile-size={Math.round(tile * 10) / 10}>
      {spots.map((spot, i) => (
        <ClassicTile
          key={`${Math.min(spot.first, spot.second)}-${Math.max(spot.first, spot.second)}`}
          className={i === last ? "classicLineTile last" : "classicLineTile"}
          first={spot.first}
          second={spot.second}
          lying={spot.lying}
          look={spot.seat === undefined ? undefined : seats[spot.seat].person.loadout}
          isAlive={i === last}
          style={corner(spot, tile)}
        />
      ))}
      {children}
    </div>
  );
}

/**
 * Classic's line. When the player has picked a tile that fits both ends, both ends
 * offer a slot to put it.
 */
export function ClassicLine({
  view: { line, first, last },
  box,
  seats,
  choosing,
  onEnd,
  t
}: {
  readonly view: Pick<TableView, "line" | "first" | "last">;
  readonly box: LineBox;
  readonly seats: Four<SeatLook>;
  readonly choosing: boolean;
  readonly onEnd: (end: End) => void;
  readonly t: ClassicTexts;
}) {
  const layout = useMemo(() => layoutLine(line, first, box), [line, first, box]);
  const { tile, ends } = layout;
  return (
    <LaidTiles layout={layout} seats={seats} last={last}>
      {choosing && ends !== null
        ? (["left", "right"] as const).map((end) => {
            const spot = ends[end];
            const at = corner(spot, tile);
            return (
              <button
                key={end}
                type="button"
                className="classicSlot"
                data-end={end}
                aria-label={t(end === "left" ? "placeLeft" : "placeRight")}
                style={{ left: at.left, top: at.top, width: spot.lying ? 2 * tile : tile, height: spot.lying ? tile : 2 * tile }}
                onClick={() => onEnd(end)}
              />
            );
          })
        : null}
    </LaidTiles>
  );
}
