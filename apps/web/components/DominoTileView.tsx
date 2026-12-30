"use client";

import type { DominoTile } from "@domino-poker/core";
import type { CSSProperties } from "react";

import { backArt, isFrozenCrest } from "../lib/store/shopArt";
import { useTileLook, type TileChoice, type TileMark } from "../lib/tileLook";
import { FrozenTile } from "./crystal/FrozenTile";
import { LivingStone } from "./crystal/LivingStone";

/** The standard tile shows its state with its whole face. */
const STANDARD_CLASS: Readonly<Record<TileMark, string>> = { trump: "trumpTile", ace: "aceTile", off: "disabledTile", wait: "disabledTile", pick: "" };

export function DominoTileView({
  tile,
  isPlayable = true,
  isWaiting = false,
  isPicked = false,
  isStill = false,
  look
}: {
  readonly tile: DominoTile;
  readonly isPlayable?: boolean;
  /** Of a player who may play no tile now, for it is not their turn or they are bidding: none is any worse than another. */
  readonly isWaiting?: boolean;
  /** The tile that stands out from the hand. Drawn by the tile itself only on a material: the standard one leaves it to what it lies in. */
  readonly isPicked?: boolean;
  /** One of many, or a small one among words: the light in a tile of Living Crystal stands. */
  readonly isStill?: boolean;
  /** What the player whose tile it is chose for it. */
  readonly look?: TileChoice | undefined;
}) {
  const { marks, material, vault, spark } = useTileLook(tile, isWaiting ? "wait" : !isPlayable ? "off" : isPicked ? "pick" : "open", look);
  const layers = {
    ...(material && {
      "data-mat": material.name,
      style: { "--m-x": `${material.shift.x}px`, "--m-y": `${material.shift.y}px` } as CSSProperties
    }),
    ...(vault > 0 && { "data-vault": vault }),
    ...((material !== undefined || vault > 0) && { "data-st": marks.join(" ") })
  };
  return (
    <span className={`dominoTile ${marks.map((mark) => STANDARD_CLASS[mark]).join("")}`} {...layers}>
      <LivingStone of={material} isAlive={!isStill} />
      <TilePips tile={tile} />
      {/* No two of the eight trumps have as many pips: each twinkles in its own time. */}
      {spark ? <span className="trumpSpark" aria-hidden="true" style={{ animationDelay: `${(tile.side1 + tile.side2) * -0.37}s` }} /> : null}
    </span>
  );
}

/** What is on the face of any tile, whatever it is made of. */
export function TilePips({ tile }: { readonly tile: DominoTile }) {
  return (
    <>
      <span className="tileHalf">{renderPips(tile.side1)}</span>
      <span className="tileDivider" />
      <span className="tileHalf">{renderPips(tile.side2)}</span>
    </>
  );
}

/**
 * A tile face down. `back`: the back its player wears, one for all their tiles. It is
 * never chosen by the tile, which it would give away. Without one, the standard back.
 * Only Frozen Crest shows the `crest` of its player's team (`useWornCrest`), and a `piece`
 * of its stone, by where the tile lies; a whole hand of it is a `FrozenHand`.
 */
export function HiddenTile({
  orientation,
  back,
  crest,
  piece,
  style
}: {
  readonly orientation: "horizontal" | "vertical";
  readonly back?: string | undefined;
  readonly crest?: string | undefined;
  readonly piece?: number;
  readonly style?: CSSProperties;
}) {
  if (isFrozenCrest(back)) return <FrozenTile turn={orientation === "vertical" ? 0 : 90} piece={piece} crest={crest} style={style} />;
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
