import { fives } from "@domino-poker/core/classic";
import { useContext, useEffect, useState, type CSSProperties } from "react";

import { scoreSize } from "../../lib/audio/tableSounds";
import type { LineBox, Spot } from "../../lib/classic/layoutLine";
import { POINTS_SHOWN_MS } from "../../lib/classic/scene";
import { effectsAllowed } from "../../lib/effects/motion";
import { TileDown } from "../../lib/slam/useLanding";

/** How many sparks fly round points of each size (`scoreSize`). */
const SPARKS = { 1: 0, 2: 8, 3: 14 } as const;

/** The points are never written smaller than this, however small the tiles are. */
const SMALLEST = 26;

interface Point {
  readonly x: number;
  readonly y: number;
}

/** What the points stand beside, and what they keep clear of. */
interface Around {
  /** A tile's short side. */
  readonly tile: number;
  /** The tile that scored. */
  readonly spot: Spot;
  /** Where the numbers at the ends stand. */
  readonly ends: readonly Point[];
  readonly box: LineBox;
}

/**
 * The tiles that have hit the table (`TileDown`), and what the newest of them has scored:
 * for a while after it came down before the viewer's eyes, then 0.
 */
export function useLanded(laid: readonly fives.LaidTile[]): { readonly down: readonly fives.LaidTile[]; readonly points: number } {
  const down = useContext(TileDown) ? laid : laid.slice(0, -1);
  /** So many tiles are no news any more. */
  const [told, setTold] = useState(down.length);
  useEffect(() => {
    const timer = setTimeout(() => setTold(down.length), POINTS_SHOWN_MS);
    return () => clearTimeout(timer);
  }, [down.length]);
  return { down, points: told === down.length ? 0 : fives.playPoints(fives.sumOf(down)) };
}

/** "+15" beside the tile that made it, larger the more it is; from 15 on with sparks. */
export function ScoreBurst({ points, ...around }: Around & { readonly points: number }) {
  const size = scoreSize(points);
  const fontSize = Math.max(around.tile * 1.05, SMALLEST) + size * 4;
  const words = `+${points}`;
  const { x, y } = scoreAt(around, fontSize, words);
  const sparks = effectsAllowed() ? SPARKS[size] : 0;
  return (
    <span className="fivesScore" data-size={size} style={{ left: x, top: y, fontSize }}>
      <b>{words}</b>
      {Array.from({ length: sparks }, (_, nth) => (
        <i key={nth} style={{ "--a": `${(360 / sparks) * nth}deg` } as CSSProperties} />
      ))}
    </span>
  );
}

/**
 * The middle of the points: over its tile, else under it, left or right of it, so that at
 * their widest they stay inside the line's box and cover no end's number. Where no side
 * is free, pushed into the box.
 */
export function scoreAt({ tile, spot, ends, box }: Around, fontSize: number, words: string): Point {
  // Half of the words' width and height at the largest moment of their motion (fivesRise in classic-fives.css: 1.25).
  const [w, h] = [1.25 * (0.32 * words.length + 0.1) * fontSize, 0.75 * fontSize];
  const [dx, dy] = [(spot.lying ? tile : tile / 2) + w, (spot.lying ? tile / 2 : tile) + h];
  const sides = [[0, -dy], [0, dy], [-dx, 0], [dx, 0]] as const;
  const places = sides.map(([x, y]) => {
    const wanted = { x: spot.cx + x, y: spot.cy + y };
    const at = { x: within(wanted.x, box.x0 + w, box.x1 - w), y: within(wanted.y, box.y0 + h, box.y1 - h) };
    return { at, pushed: at.x !== wanted.x || at.y !== wanted.y };
  });
  const clear = places.filter(({ at }) => ends.every((end) => Math.abs(end.x - at.x) > w + 0.45 * tile || Math.abs(end.y - at.y) > h + 0.35 * tile));
  return (clear.find(({ pushed }) => !pushed) ?? clear[0] ?? places[0]!).at;
}

const within = (value: number, least: number, most: number): number => Math.min(most, Math.max(least, value));
