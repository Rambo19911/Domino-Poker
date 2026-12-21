import type { CSSProperties } from "react";

/** Which of a half's nine places hold a pip, for 0–6: the same faces as Domino Poker's tiles. */
const FACES: readonly (readonly number[])[] = [[], [4], [0, 8], [0, 4, 8], [0, 2, 6, 8], [0, 2, 4, 6, 8], [0, 2, 3, 5, 6, 8]];

/**
 * One half of a tile. A lying tile's face is turned a quarter, as a real tile's is
 * when it is laid down.
 */
export function TileHalf({ pips, lying = false }: { readonly pips: number; readonly lying?: boolean }) {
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

/**
 * A Classic tile: `size` is its short side, the long side twice that. Standing, `first`
 * is the top half; lying, the left half. It is the line's tile, the hand's and the
 * opened hands' (no trump or ace colours: Classic has none).
 */
export function ClassicTile({
  first,
  second,
  lying = false,
  size,
  className,
  style
}: {
  readonly first: number;
  readonly second: number;
  readonly lying?: boolean;
  readonly size?: number;
  readonly className?: string;
  readonly style?: CSSProperties;
}) {
  return (
    <span
      className={`classicTile${lying ? " lying" : ""}${className ? ` ${className}` : ""}`}
      style={size === undefined ? style : { ...style, fontSize: size }}
      data-tile={`${first}-${second}`}
    >
      <TileHalf pips={first} lying={lying} />
      <span className="classicDivider" />
      <TileHalf pips={second} lying={lying} />
    </span>
  );
}
