"use client";

import { isAce, isTrump } from "@domino-poker/core";
import type { DominoTile } from "@domino-poker/core";
import type { CSSProperties } from "react";

import { backArt } from "../lib/store/shopArt";

export function DominoTileView({
  tile,
  isPlayable = true
}: {
  readonly tile: DominoTile;
  readonly isPlayable?: boolean;
}) {
  const tileClass = !isPlayable ? "disabledTile" : isTrump(tile) ? "trumpTile" : isAce(tile) ? "aceTile" : "";
  return (
    <span className={`dominoTile ${tileClass}`}>
      <span className="tileHalf">{renderPips(tile.side1)}</span>
      <span className="tileDivider" />
      <span className="tileHalf">{renderPips(tile.side2)}</span>
    </span>
  );
}

/**
 * A tile face down. `back`: the back its player wears, one for all their tiles. It is
 * never chosen by the tile, which it would give away. Without one, the standard back.
 */
export function HiddenTile({
  orientation,
  back,
  style
}: {
  readonly orientation: "horizontal" | "vertical";
  readonly back?: string | undefined;
  readonly style?: CSSProperties;
}) {
  const shape = `hiddenTile ${orientation === "vertical" ? "hiddenVertical" : "hiddenHorizontal"}`;
  const art = backArt(back);
  if (art !== undefined) {
    return (
      <span className={`${shape} hiddenWithBack`} style={{ ...style, "--back-color": art.color } as CSSProperties}>
        <img src={art.src} alt="" decoding="sync" draggable={false} />
      </span>
    );
  }
  return (
    <span className={shape} style={style}>
      <span className="hiddenTileSide" />
      <span className="hiddenDivider" />
      <span className="hiddenTileSide" />
    </span>
  );
}

function renderPips(count: number) {
  return (
    <span className={`pips pips-${count}`} aria-hidden="true">
      {Array.from({ length: count }).map((_, index) => (
        <span className="pip" key={index} />
      ))}
    </span>
  );
}
