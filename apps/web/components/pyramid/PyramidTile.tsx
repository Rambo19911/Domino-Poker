import { tileKey, tileTotalValue, type DominoTile } from "@domino-poker/core";
import { useRef } from "react";

import type { Rect } from "../../lib/classic/tableLayout";
import type { PyramidTexts } from "../../lib/pyramid/texts";
import type { TileChoice } from "../../lib/tileLook";
import { box } from "../classic/ClassicSeats";
import { ClassicTile } from "../classic/ClassicTile";
import { useLeaving, type GoneTile, type TilePlace } from "./usePyramidMotion";

export interface PyramidTileProps extends TilePlace {
  /** To move it. */
  readonly ref: (element: HTMLElement | null) => void;
  readonly tile: DominoTile;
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

const styleOf = (place: Rect) => ({ ...box(place), fontSize: Math.min(place.w, place.h) });

function Face({ tile, place, look }: Pick<PyramidTileProps, "tile" | "place" | "look">) {
  return <ClassicTile first={tile.side1} second={tile.side2} lying={place.w > place.h} look={look} />;
}

/** A tile of the pyramid. A covered one answers a touch too, but there is nothing it can be used for: it is no button. */
export function PyramidTile({ ref, tile, place, at, alone, picked, lit, blocks, look, t, onTouch }: PyramidTileProps) {
  const where = WHERE[at];
  const spoken = t("tileSpoken", { tile: tileKey(tile), count: tileTotalValue(tile) });
  const shared = {
    className: "pyrTile",
    style: styleOf(place),
    "aria-label": where === null ? spoken : `${spoken}, ${t(where)}`,
    "data-at": at,
    "data-alone": alone || undefined,
    "data-lit": lit || undefined,
    "data-picked": picked || undefined,
    "data-blocks": blocks || undefined,
    onClick: onTouch
  };
  const face = <Face tile={tile} place={place} look={look} />;
  return at === "covered" ? (
    <span ref={ref} role="img" {...shared}>
      {face}
    </span>
  ) : (
    <button ref={ref} type="button" aria-pressed={picked} {...shared}>
      {face}
    </button>
  );
}

/** A tile on its way out: only a picture, for no finger, key or reader. */
export function LeavingTile({ gone, look, onEnd }: { readonly gone: GoneTile; readonly look: TileChoice | undefined; readonly onEnd: (gone: GoneTile) => void }) {
  const element = useRef<HTMLSpanElement>(null);
  useLeaving(element, gone, onEnd);
  return (
    <span ref={element} className="pyrTile" style={styleOf(gone.place)} data-at="gone" aria-hidden="true">
      <Face tile={gone.tile} place={gone.place} look={look} />
    </span>
  );
}
