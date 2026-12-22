import type { Pip, PlacedTile, Seat } from "@domino-poker/core/classic";

/**
 * Where each tile of the line lies on the table: the prototype's snake
 * (`classic-table.html`, `snake`), as a pure function.
 *
 * The round's first tile lies in the middle of the box and never moves. The right
 * end grows to the right and, when a row is full, turns down: one tile stands under
 * the last half of the row's last tile, and the next row runs back to the left. The
 * left end does the same to the left and up. A double stands across the line.
 *
 * Every tile has one size, `tile` (the short side; a tile is `tile` × 2·`tile`). The
 * largest size that keeps every tile, and the two end slots, inside the box is used,
 * so the line only shrinks as it grows. It shrinks down to `minTile`, a size at which
 * a full line of all 28 tiles fits the smallest screen; only a box smaller than that
 * goes below it.
 */

/** The area the line may use, and the largest and smallest tile sizes, all in one unit. */
export interface LineBox {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
  readonly maxTile: number;
  readonly minTile: number;
}

/** Where a tile (or an end slot) lies: its centre, and whether it lies across the row (two tiles wide). */
export interface Spot {
  readonly cx: number;
  readonly cy: number;
  readonly lying: boolean;
}

/** A tile's numbers where it lies: `first` is the left half of a lying tile or the top half of a standing one. */
interface FaceSpot extends Spot {
  readonly first: Pip;
  readonly second: Pip;
}

/** A tile of the line, and the seat that played it if the line says so. */
export interface TileSpot extends FaceSpot {
  readonly seat?: Seat | undefined;
}

/** The two places the next tile can go: beside the left end and beside the right end. */
export interface LineEnds {
  readonly left: Spot;
  readonly right: Spot;
}

export interface LineLayout {
  readonly tile: number;
  /** In the line's order, left end first. */
  readonly spots: readonly TileSpot[];
  /** `null` before the round's first tile: then any tile starts the line. */
  readonly ends: LineEnds | null;
}

/** Each try is this much smaller than the one before. */
const SHRINK = 0.9;
/** A box with no room even for a tile this small gets no smaller tiles: it has none to give. */
const SMALLEST_TRY = 1;

export function layoutLine(tiles: readonly PlacedTile[], first: number, box: LineBox): LineLayout {
  if (tiles.length === 0) {
    return { tile: box.maxTile, spots: [], ends: null };
  }
  let tile = box.maxTile;
  let layout = snake(tiles, first, box, tile);
  while (!fits(layout, box) && tile > SMALLEST_TRY) {
    tile = tile > box.minTile ? Math.max(box.minTile, tile * SHRINK) : tile * SHRINK;
    layout = snake(tiles, first, box, tile);
  }
  return layout;
}

/** The gap between two tiles of the line. */
function gapFor(tile: number): number {
  return Math.max(2, Math.round(tile * 0.06));
}

/** One tile of an arm as the arm meets it: the number it touches the line with, and its other one. */
interface Link {
  readonly near: Pip;
  readonly far: Pip;
}

/** The slot after an arm's last tile: any tile that is not a double. */
const SLOT: Link = { near: 0, far: 1 };

/** How far an arm has come: the edge it grows from, its row and direction, and a corner it just turned. */
interface Walk {
  readonly x: number;
  readonly row: number;
  readonly dir: 1 | -1;
  /** The x of the standing corner tile just placed, or `null`. */
  readonly corner: number | null;
}

/** The geometry both arms share. */
interface Table {
  readonly box: LineBox;
  readonly tile: number;
  readonly gap: number;
  readonly mid: number;
  /** Rows turn this way: +1 down (the right end), -1 up (the left end). */
  readonly turn: 1 | -1;
}

function snake(tiles: readonly PlacedTile[], first: number, box: LineBox, tile: number): LineLayout {
  const gap = gapFor(tile);
  const mid = (box.y0 + box.y1) / 2;
  const cx = (box.x0 + box.x1) / 2;
  const start = tiles[first]!;
  const double = start.left === start.right;
  const half = double ? tile / 2 : tile;
  const anchor: FaceSpot = { cx, cy: mid, lying: !double, first: start.left, second: start.right };
  const right = arm(
    tiles.slice(first + 1).map((t) => ({ near: t.left, far: t.right })),
    { x: cx + half, row: 0, dir: 1, corner: null },
    { box, tile, gap, mid, turn: 1 }
  );
  const left = arm(
    tiles
      .slice(0, first)
      .map((t) => ({ near: t.right, far: t.left }))
      .reverse(),
    { x: cx - half, row: 0, dir: -1, corner: null },
    { box, tile, gap, mid, turn: -1 }
  );
  return {
    tile,
    spots: [...left.spots.reverse(), anchor, ...right.spots].map((spot, i) => ({ ...spot, seat: tiles[i]!.seat })),
    ends: { left: left.slot, right: right.slot }
  };
}

/** One arm of the line, from the first tile outwards, and the slot after its last tile. */
function arm(links: readonly Link[], from: Walk, table: Table): { spots: FaceSpot[]; slot: Spot } {
  const spots: FaceSpot[] = [];
  let walk = from;
  for (const link of links) {
    const placed = place(link, walk, table);
    spots.push(placed.spot);
    walk = placed.walk;
  }
  const { cx, cy, lying } = place(SLOT, walk, table).spot;
  return { spots, slot: { cx, cy, lying } };
}

/**
 * The next tile of an arm. After a corner it lies under the corner's lower (upper) half,
 * heading back. Otherwise it goes on along the row if it fits (a double only with room
 * for one more tile after it, so a double never stands at the row's end where the corner
 * would hit it); if not, it is the corner: it stands under the last half of the row's
 * last tile, and the arm moves to the next row.
 */
function place(link: Link, walk: Walk, table: Table): { spot: FaceSpot; walk: Walk } {
  const { tile, gap, mid, box, turn } = table;
  const rowY = mid + walk.row * (3 * tile + 2 * gap);
  const { dir } = walk;
  if (walk.corner !== null) {
    const spot = halves(link, dir === 1, { cx: walk.corner + (dir * tile) / 2, cy: rowY, lying: true });
    return { spot, walk: { ...walk, x: walk.corner + dir * 1.5 * tile, corner: null } };
  }
  const double = link.near === link.far;
  const along = double ? tile : 2 * tile;
  const far = walk.x + dir * (gap + along);
  const room = double ? far + dir * (gap + 2 * tile) : far;
  if (dir === 1 ? room <= box.x1 : room >= box.x0) {
    const spot = halves(link, dir === 1, { cx: walk.x + dir * (gap + along / 2), cy: rowY, lying: !double });
    return { spot, walk: { ...walk, x: far } };
  }
  const corner = walk.x - (dir * tile) / 2;
  const spot = halves(link, turn === 1, { cx: corner, cy: rowY + turn * (1.5 * tile + gap), lying: false });
  return { spot, walk: { x: walk.x, row: walk.row + turn, dir: dir === 1 ? -1 : 1, corner } };
}

/** The tile's numbers on its halves: the near number first when the tile points right (down). */
function halves(link: Link, nearFirst: boolean, spot: Spot): FaceSpot {
  return nearFirst ? { ...spot, first: link.near, second: link.far } : { ...spot, first: link.far, second: link.near };
}

/** Every tile and both end slots lie inside the box. */
function fits(layout: LineLayout, box: LineBox): boolean {
  const spots: Spot[] = [...layout.spots, ...(layout.ends === null ? [] : [layout.ends.left, layout.ends.right])];
  return spots.every((spot) => {
    const w = spot.lying ? layout.tile : layout.tile / 2;
    const h = spot.lying ? layout.tile / 2 : layout.tile;
    return spot.cx - w >= box.x0 && spot.cx + w <= box.x1 && spot.cy - h >= box.y0 && spot.cy + h <= box.y1;
  });
}
