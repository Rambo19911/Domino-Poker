import { tileKey, tileTotalValue, type DominoTile } from "@domino-poker/core";

import type { Rect } from "../../lib/classic/tableLayout";
import type { PyramidTexts } from "../../lib/pyramid/texts";
import type { TileChoice } from "../../lib/tileLook";
import { box } from "../classic/ClassicSeats";
import { ClassicTile } from "../classic/ClassicTile";

export interface PyramidTileProps {
  readonly tile: DominoTile;
  readonly place: Rect;
  /** Only a free tile and one in a pocket can be taken. */
  readonly at: "free" | "pocket" | "covered";
  /** It goes at one touch, by itself. */
  readonly alone: boolean;
  readonly picked: boolean;
  /** It goes with the picked one. */
  readonly lit: boolean;
  /** It lies on the covered tile that was touched. */
  readonly blocks: boolean;
  readonly look: TileChoice | undefined;
  readonly t: PyramidTexts;
  readonly onTouch: () => void;
}

/** What a reader hears after the tile's points. */
const WHERE = { free: null, pocket: "tileParked", covered: "tileCovered" } as const;

/** A tile of the pyramid. A covered one answers a touch too, but there is nothing it can be used for: it is no button. */
export function PyramidTile({ tile, place, at, alone, picked, lit, blocks, look, t, onTouch }: PyramidTileProps) {
  const where = WHERE[at];
  const spoken = t("tileSpoken", { tile: tileKey(tile), count: tileTotalValue(tile) });
  const shared = {
    className: "pyrTile",
    style: { ...box(place), fontSize: Math.min(place.w, place.h) },
    "aria-label": where === null ? spoken : `${spoken}, ${t(where)}`,
    "data-at": at,
    "data-alone": alone || undefined,
    "data-lit": lit || undefined,
    "data-picked": picked || undefined,
    "data-blocks": blocks || undefined,
    onClick: onTouch
  };
  const face = <ClassicTile first={tile.side1} second={tile.side2} lying={place.w > place.h} look={look} />;
  return at === "covered" ? (
    <span role="img" {...shared}>
      {face}
    </span>
  ) : (
    <button type="button" aria-pressed={picked} {...shared}>
      {face}
    </button>
  );
}
