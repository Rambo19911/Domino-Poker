"use client";

import type { CSSProperties } from "react";

import { useTileFace, type TileChoice, type TileMaterial, type TileState } from "../../lib/tileLook";
import { LivingStone } from "../crystal/LivingStone";

/** Which of a half's nine places hold a pip, for 0–6: the same faces as Domino Poker's tiles. */
const FACES: readonly (readonly number[])[] = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

/**
 * One half of a tile. A lying tile's face is turned a quarter, as a real tile's is
 * when it is laid down.
 */
function TileHalf({ pips, lying = false }: { readonly pips: number; readonly lying?: boolean }) {
  const face = FACES[pips] ?? [];
  return (
    <span className="classicHalf" aria-hidden="true">
      {Array.from({ length: 9 }, (_, i) => {
        const at = lying ? (2 - (i % 3)) * 3 + Math.floor(i / 3) : i;
        return <i key={i} className={face.includes(at) ? "on" : undefined} />;
      })}
    </span>
  );
}

/** A share, not a length: it covers a tile of any size, standing or lying. */
function partStyle({ x, y }: TileMaterial["part"]): CSSProperties {
  return { "--m-x": `${Math.round(x * 100)}%`, "--m-y": `${Math.round(y * 100)}%` } as CSSProperties;
}

/**
 * A Classic tile: `size` is its short side, the long side twice that. Standing, `first`
 * is the top half; lying, the left half. It is the line's tile, the hand's and the
 * opened hands' (no trump or ace colours: Classic has none). `look`: what the player
 * whose tile it is chose for it; `state` is drawn by the tile itself only on a
 * material or under an engraving: the standard one leaves it to what it lies in.
 * `isAlive`: the light in a tile of Living Crystal moves; not where many lie.
 */
export function ClassicTile({
  first,
  second,
  lying = false,
  size,
  look,
  state = "open",
  isAlive = false,
  className,
  style
}: {
  readonly first: number;
  readonly second: number;
  readonly lying?: boolean;
  readonly size?: number;
  readonly look?: TileChoice | undefined;
  readonly state?: TileState;
  readonly isAlive?: boolean;
  readonly className?: string;
  readonly style?: CSSProperties;
}) {
  const { material, vault } = useTileFace({ side1: first, side2: second }, look);
  return (
    <span
      className={`classicTile${lying ? " lying" : ""}${className ? ` ${className}` : ""}`}
      style={{ ...style, ...(size === undefined ? {} : { fontSize: size }), ...(material === undefined ? {} : partStyle(material.part)) }}
      data-tile={`${first}-${second}`}
      {...(material !== undefined && { "data-mat": material.name })}
      {...(vault > 0 && { "data-vault": vault })}
      {...((material !== undefined || vault > 0) && { "data-st": state })}
    >
      <LivingStone of={material} isAlive={isAlive} />
      <TileHalf pips={first} lying={lying} />
      <span className="classicDivider" />
      <TileHalf pips={second} lying={lying} />
    </span>
  );
}
