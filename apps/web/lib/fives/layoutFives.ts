import { fives } from "@domino-poker/core/classic";

import type { LineBox, Spot, TileSpot } from "../classic/layoutLine";

/**
 * Where each tile of an All Fives table lies: a line with up to four arms, as a pure
 * function of the tiles in the order they were played.
 *
 * The round's first tile lies in the middle of the box. The main line grows from it to
 * the left and to the right; once the first double (the spinner) has a tile on both
 * sides, two more arms grow out of its two short ends. Every arm runs straight for as
 * long as it can and turns a corner when it meets the edge of the box or another arm.
 *
 * The tiles are laid one after another, each only with regard to those already lying.
 * So a new tile never moves an old one: only when a tile finds no place does the whole
 * table get the next smaller size, and is laid again.
 *
 * Units: `tile` is a tile's short side; a tile is `tile` x 2·`tile`.
 */

type Arm = fives.Arm;
type Laid = fives.LaidTile;

export type ArmSpots = Readonly<Partial<Record<Arm, Spot>>>;

export interface FivesLayout {
  readonly tile: number;
  /** In the order the tiles were played. */
  readonly spots: readonly TileSpot[];
  /** Where the next tile of each open arm goes (drawn for a tile that is not a double, as Classic's slot is). */
  readonly slots: ArmSpots;
}

/** Each try is this much smaller than the one before, as in Classic's snake. */
const SHRINK = 0.9;
const SMALLEST_TRY = 1;
/** Tiles that do not touch keep at least this share of a tile between them, so two arms never look joined. */
export const CLEARANCE = 0.5;

/** The gap between two tiles that touch: Classic's. */
export function gapFor(tile: number): number {
  return Math.max(2, Math.round(tile * 0.06));
}

interface Dir {
  readonly x: number;
  readonly y: number;
}

interface Rect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

/** The outer end of an arm: the middle of its last tile's outer edge, and which way the arm runs. */
interface Tip extends Dir {
  readonly dir: Dir;
  /** After a double (and at the spinner) the arm goes on straight: a corner there would look like an arm of its own. */
  readonly straightOnly: boolean;
  /** The tile the tip belongs to: the only one the next tile may touch. */
  readonly owner: number;
}

interface Placement {
  readonly rect: Rect;
  readonly tip: Tip;
}

/** The table at one size while it is being laid. */
interface Table {
  readonly box: LineBox;
  readonly tile: number;
  readonly gap: number;
  readonly rects: readonly Rect[];
  /** Tips of the arms that are open, and of the two that will open at the spinner. */
  readonly tips: Readonly<Partial<Record<Arm, Tip>>>;
  /** Index of the first double, once there is one. */
  readonly spinner: number | null;
}

const add = (a: Dir, b: Dir, times: number): Dir => ({ x: a.x + b.x * times, y: a.y + b.y * times });
const back = (d: Dir): Dir => ({ x: -d.x, y: -d.y });
const clockwise = (d: Dir): Dir => ({ x: -d.y, y: d.x });

export function layoutFives(laid: readonly Laid[], box: LineBox): FivesLayout {
  if (laid.length === 0) return { tile: box.maxTile, spots: [], slots: {} };
  let tile = box.maxTile;
  let table = layAll(laid, box, tile);
  while (table === null && tile > SMALLEST_TRY) {
    tile = tile > box.minTile ? Math.max(box.minTile, tile * SHRINK) : tile * SHRINK;
    table = layAll(laid, box, tile);
  }
  if (table === null) throw new RangeError("The box has no room for a tile");
  return {
    tile,
    spots: table.rects.map((rect, i) => faceOf(rect, laid[i]!, table.outward[i]!)),
    slots: nextSpots(table)
  };
}

/** The half of an open arm's next place that touches the arm: there stands what the end counts. */
export function endAt({ tile, spots, slots }: FivesLayout, laid: readonly Laid[], arm: Arm): Dir {
  const { cx, cy, lying } = slots[arm]!;
  const from = spots[ownerOf(laid, arm)]!;
  const [dx, dy] = lying ? [tile / 2, 0] : [0, tile / 2];
  const halves = [{ x: cx - dx, y: cy - dy }, { x: cx + dx, y: cy + dy }] as const;
  const [first, second] = halves.map(({ x, y }) => Math.hypot(x - from.cx, y - from.cy)) as [number, number];
  return first < second ? halves[0] : halves[1];
}

/** The tile an open arm goes on from: its last one; before it has any, the round's first tile or the spinner. */
function ownerOf(laid: readonly Laid[], arm: Arm): number {
  const last = laid.map((one) => one.arm).lastIndexOf(arm);
  if (last >= 0) return last;
  return arm === "left" || arm === "right" ? 0 : laid.findIndex((one) => one.near === one.far);
}

/** Where the next tile of each open arm goes at this size. */
function nextSpots(table: Table): ArmSpots {
  const spots: Partial<Record<Arm, Spot>> = {};
  for (const arm of openArms(table)) {
    const next = nextPlace(table, arm, false);
    if (next !== null) spots[arm] = spotOf(next.rect);
  }
  return spots;
}

type LaidTable = Table & { readonly outward: readonly number[] };

/** Lays every tile at one size; `null` when a tile, or the next one of some arm, has no place. */
function layAll(laid: readonly Laid[], box: LineBox, tile: number): LaidTable | null {
  let table: Table | null = { box, tile, gap: gapFor(tile), rects: [], tips: {}, spinner: null };
  const outward: number[] = [];
  for (const one of laid) {
    table = layOne(table, one);
    if (table === null || !everyArmGoesOn(table)) return null;
    const { dir } = table.tips[one.arm ?? "right"]!;
    outward.push(dir.x + dir.y);
  }
  return { ...table, outward };
}

function layOne(table: Table, one: Laid): Table | null {
  const double = one.near === one.far;
  const placed = one.arm === null ? firstPlace(table, double) : nextPlace(table, one.arm, double);
  if (placed === null) return null;
  const index = table.rects.length;
  const rects = [...table.rects, placed.rect];
  const tips = one.arm === null ? { right: placed.tip, left: opposite(placed.rect, placed.tip) } : { ...table.tips, [one.arm]: placed.tip };
  if (!double || table.spinner !== null) return { ...table, rects, tips };
  return { ...table, rects, tips: { ...tips, ...sideTips(placed.rect, table.tile, index) }, spinner: index };
}

function firstPlace({ box, tile }: Table, double: boolean): Placement | null {
  const centre = { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2 };
  const dir = { x: 1, y: 0 };
  const half = double ? tile / 2 : tile;
  const rect = around(centre, dir, double, tile);
  return inside(rect, box) ? { rect, tip: { ...add(centre, dir, half), dir, straightOnly: double, owner: 0 } } : null;
}

/** The first tile has two tips: the left one mirrors the right. */
function opposite(rect: Rect, right: Tip): Tip {
  return { ...right, x: rect.x0, dir: back(right.dir) };
}

/** The spinner's two short ends. "Up" is the end nearer the top, or the left when the spinner lies. */
function sideTips(rect: Rect, tile: number, owner: number): Pick<Record<Arm, Tip>, "up" | "down"> {
  const { cx, cy, lying } = spotOf(rect);
  const dir = lying ? { x: 1, y: 0 } : { x: 0, y: 1 };
  const tip = (d: Dir): Tip => ({ ...add({ x: cx, y: cy }, d, tile), dir: d, straightOnly: true, owner });
  return { up: tip(back(dir)), down: tip(dir) };
}

/** The side arms open once neither end of the main line is the spinner itself. */
function openArms({ tips, spinner }: Table): readonly Arm[] {
  const covered = spinner !== null && tips.left?.owner !== spinner && tips.right?.owner !== spinner;
  return covered ? fives.ARMS : ["left", "right"];
}

/** No arm, not even one that has yet to open, is ever walled in, and no two next places overlap. */
function everyArmGoesOn(table: Table): boolean {
  const next = fives.ARMS.filter((arm) => table.tips[arm] !== undefined).map((arm) => nextPlace(table, arm, false));
  return next.every((one, i) => one !== null && next.slice(0, i).every((other) => other !== null && apart(one.rect, other.rect, table.gap)));
}

/** Where an arm's next tile goes: the first of the ways on that harms no arm, else the least harmful; `null` when nothing is free. */
function nextPlace(table: Table, arm: Arm, double: boolean): Placement | null {
  const tip = table.tips[arm];
  if (tip === undefined) return null;
  let best: Placement | null = null;
  let least = Infinity;
  for (const way of freeWays(table, tip, double)) {
    const harm = harmDone(withTile(table, way, { ...table.tips, [arm]: way.tip }));
    if (harm < least) [best, least] = [way, harm];
  }
  return best;
}

function withTile(table: Table, { rect }: Placement, tips: Table["tips"] = table.tips): Table {
  return { ...table, rects: [...table.rects, rect], tips };
}

function freeWays(table: Table, tip: Tip, double: boolean): readonly Placement[] {
  return ways(table, tip, double).filter((way) => isFree(table, way.rect, tip.owner));
}

/** The ways a tile can go on from a tip, best first: straight on, round the last tile's outer half, round the corner one tile ahead. */
function ways(table: Table, tip: Tip, double: boolean): readonly Placement[] {
  const { tile, gap } = table;
  const owner = table.rects.length;
  const long = double ? tile : 2 * tile;
  const from = (start: Dir, dir: Dir): Placement => ({
    rect: around(add(start, dir, long / 2), dir, double, tile),
    tip: { ...add(start, dir, long), dir, straightOnly: double, owner }
  });
  const straight = from(add(tip, tip.dir, gap), tip.dir);
  if (tip.straightOnly) return [straight];
  // Every arm turns clockwise when it can, so the four go round the spinner like a pinwheel and each has its own corner.
  const sides = [clockwise(tip.dir), back(clockwise(tip.dir))];
  const lastHalf = add(tip, tip.dir, -tile / 2);
  const round = sides.map((dir) => from(add(lastHalf, dir, tile / 2 + gap), dir));
  if (double) return [straight, ...round];
  const corner = add(tip, tip.dir, gap + tile / 2);
  return [straight, ...round, ...sides.map((dir) => from(add(corner, dir, -tile / 2), dir))];
}

/** How many things some arm could no longer do: take a next tile, or take a double and go on after it. */
function harmDone(table: Table): number {
  return fives.ARMS.reduce((harm, arm) => {
    const tip = table.tips[arm];
    if (tip === undefined) return harm;
    return harm + Number(!goesOn(table, tip)) + Number(!takesDouble(table, tip));
  }, 0);
}

function goesOn(table: Table, tip: Tip): boolean {
  return freeWays(table, tip, false).length > 0;
}

/**
 * A double fits, and a tile after it. Before the spinner has come any double will be it, and
 * needs room on all its sides: without this the spinner may come beside the edge, and the
 * whole table has to shrink for its arms.
 */
function takesDouble(table: Table, tip: Tip): boolean {
  return freeWays(table, tip, true).some((way) => {
    const sides = table.spinner === null ? Object.values(sideTips(way.rect, table.tile, table.rects.length)) : [];
    const next = withTile(table, way);
    return [way.tip, ...sides].every((one) => goesOn(next, one));
  });
}

/** A tile centred on a point; a double lies across its arm. */
function around(centre: Dir, dir: Dir, double: boolean, tile: number): Rect {
  const lying = (dir.x !== 0) !== double;
  const [w, h] = lying ? [tile, tile / 2] : [tile / 2, tile];
  return { x0: centre.x - w, x1: centre.x + w, y0: centre.y - h, y1: centre.y + h };
}

function isFree(table: Table, rect: Rect, neighbour: number): boolean {
  const room = CLEARANCE * table.tile;
  return inside(rect, table.box) && table.rects.every((other, i) => i === neighbour || apart(rect, other, room));
}

const SLACK = 1e-6;

function apart(a: Rect, b: Rect, room: number): boolean {
  const r = room - SLACK;
  return a.x0 - b.x1 >= r || b.x0 - a.x1 >= r || a.y0 - b.y1 >= r || b.y0 - a.y1 >= r;
}

function inside(r: Rect, box: LineBox): boolean {
  return r.x0 >= box.x0 - SLACK && r.x1 <= box.x1 + SLACK && r.y0 >= box.y0 - SLACK && r.y1 <= box.y1 + SLACK;
}

function spotOf(r: Rect): Spot {
  return { cx: (r.x0 + r.x1) / 2, cy: (r.y0 + r.y1) / 2, lying: r.x1 - r.x0 > r.y1 - r.y0 };
}

/** An arm that runs right or down shows its near number first. */
function faceOf(rect: Rect, one: Laid, outward: number): TileSpot {
  const [first, second] = outward > 0 ? [one.near, one.far] : [one.far, one.near];
  return { ...spotOf(rect), first, second, seat: one.seat };
}
