import { keyOf, type CupGridView, type GridEnd } from "./grid";

/**
 * Where everything of the cup's grid stands. The cards are as large as the
 * place allows: two tables are drawn large, fifty small, and only when even
 * the smallest do not fit does the grid grow past its height and scroll.
 */
export interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface StageBlock extends Box {
  /** The stage's share of the width, its heading's place: at least `HEAD` wide. */
  readonly slot: { readonly x: number; readonly w: number };
  readonly cards: readonly Box[];
  /** Room between two cards: the threads of the inner tables run there. */
  readonly gutter: number;
}

export interface GridLayout {
  readonly width: number;
  readonly height: number;
  readonly blocks: readonly StageBlock[];
  readonly champion: Box;
}

/** The sides of a card: the least that shows four faces, and the most a first stage's needs. */
export const SMALLEST = 44;
const LARGEST = 136;
/** Later stages matter more and have fewer tables: their cards are larger. */
const STEP = 0.13;
const LARGEST_LATE = 168;
/** Narrowest heading, and the room between two stages: the least, the least where there is no other way, and the most. */
const HEAD = 104;
const ZONE_LEAST = 48;
const ZONE_TIGHT = 24;
const ZONE_MOST = 190;
const EDGE = 10;

export function gridLayout(tables: readonly number[], width: number, height: number): GridLayout {
  for (let side = LARGEST; side > SMALLEST; side -= 2) {
    const sizes = sizesOf(tables, side, height);
    if (leastWidth(sizes, ZONE_LEAST) <= width) return place(sizes, width, height);
  }
  // Not even the smallest fit: the grid grows downwards, a row at a time, until they do.
  let tall = height;
  for (let rows = 0; rows < Math.max(...tables) && leastWidth(sizesOf(tables, SMALLEST, tall), ZONE_TIGHT) > width; rows += 1) {
    tall += SMALLEST + gutterOf(SMALLEST);
  }
  return place(sizesOf(tables, SMALLEST, tall), width, tall);
}

interface BlockSize {
  readonly count: number;
  readonly side: number;
  readonly gutter: number;
  readonly columns: number;
  readonly rows: number;
  readonly w: number;
  readonly h: number;
}

const gutterOf = (side: number): number => Math.max(9, Math.round(side * 0.15));

/** Every stage's block, and the champion's place as one card more. */
function sizesOf(tables: readonly number[], side: number, height: number): readonly BlockSize[] {
  return [...tables, 1].map((count, index) => blockSize(count, Math.min(LARGEST_LATE, Math.round(side * (1 + STEP * index))), height - 2 * EDGE));
}

function blockSize(count: number, side: number, height: number): BlockSize {
  const gutter = gutterOf(side);
  const most = Math.max(1, Math.floor((height + gutter) / (side + gutter)));
  const columns = Math.ceil(count / most);
  const rows = Math.ceil(count / columns);
  return { count, side, gutter, columns, rows, w: spread(columns, side, gutter), h: spread(rows, side, gutter) };
}

const spread = (count: number, side: number, gutter: number): number => count * side + (count - 1) * gutter;

const slotOf = (size: BlockSize): number => Math.max(HEAD, size.w);

const slotsWidth = (sizes: readonly BlockSize[]): number => sizes.reduce((sum, size) => sum + slotOf(size), 0);

const leastWidth = (sizes: readonly BlockSize[], zone: number): number => slotsWidth(sizes) + (sizes.length - 1) * zone + 2 * EDGE;

function place(sizes: readonly BlockSize[], width: number, height: number): GridLayout {
  const gaps = Math.max(1, sizes.length - 1);
  const zone = Math.min(ZONE_MOST, Math.max(ZONE_TIGHT, (width - 2 * EDGE - slotsWidth(sizes)) / gaps));
  let x = Math.max(EDGE, (width - slotsWidth(sizes) - zone * gaps) / 2);
  const blocks = sizes.map((size) => {
    const block = blockAt(size, x, height);
    x += slotOf(size) + zone;
    return block;
  });
  const champion = blocks.at(-1)!.cards[0]!;
  return { width, height, blocks: blocks.slice(0, -1), champion };
}

function blockAt(size: BlockSize, slotX: number, height: number): StageBlock {
  const slot = { x: Math.round(slotX), w: slotOf(size) };
  const x = Math.round(slotX + (slot.w - size.w) / 2);
  const y = Math.round((height - size.h) / 2);
  const pitch = size.side + size.gutter;
  const lastRow = size.count - (size.rows - 1) * size.columns;
  const cards = Array.from({ length: size.count }, (_, index) => {
    const row = Math.floor(index / size.columns);
    // The last row stands in the middle when it is not full.
    const inset = row === size.rows - 1 ? Math.round(((size.columns - lastRow) * pitch) / 2) : 0;
    return { x: x + inset + (index % size.columns) * pitch, y: y + row * pitch, w: size.side, h: size.side };
  });
  return { x, y, w: size.w, h: size.h, slot, cards, gutter: size.gutter };
}

export interface Point {
  readonly x: number;
  readonly y: number;
}

/**
 * Every thread's way, by its id: along the gutters out of its block, over to
 * the next one, and along its gutters to the card.
 */
export function threadWays(view: CupGridView, layout: GridLayout): ReadonlyMap<string, readonly Point[]> {
  const boxes = boxesOf(view, layout);
  const ways = new Map<string, readonly Point[]>();
  for (const thread of view.threads) {
    const from = boxes.get(keyOf(thread.from));
    const to = boxes.get(keyOf(thread.to));
    if (from !== undefined && to !== undefined) ways.set(thread.id, wayBetween(from, to));
  }
  return ways;
}

interface Placed {
  readonly card: Box;
  readonly block: Pick<StageBlock, "x" | "y" | "w" | "h" | "gutter">;
}

function boxesOf(view: CupGridView, layout: GridLayout): ReadonlyMap<string, Placed> {
  const boxes = new Map<string, Placed>();
  view.stages.forEach((row, index) => {
    const block = layout.blocks[index];
    row.tables.forEach((table, at) => {
      const card = block?.cards[at];
      if (block !== undefined && card !== undefined) boxes.set(keyOf(table), { card, block });
    });
  });
  const end: GridEnd = "champion";
  boxes.set(keyOf(end), { card: layout.champion, block: { ...layout.champion, gutter: 0 } });
  return boxes;
}

const middle = (box: Box): number => box.y + box.h / 2;

function wayBetween(from: Placed, to: Placed): readonly Point[] {
  const out = wayOut(from);
  const into = wayIn(to);
  return [...out, ...crossing(out.at(-1)!, into[0]!), ...into];
}

/** The gutter over or under a card: the one nearer to the middle of its block, so threads gather there. */
function gutterBeside({ card, block }: Placed): number {
  const above = middle(card) > block.y + block.h / 2;
  // Threads that share a gutter lie side by side in it.
  const lane = block.gutter * (0.5 + 0.44 * (((card.x * 0.618) % 1) - 0.5));
  return above ? card.y - lane : card.y + card.h + lane;
}

function wayOut(from: Placed): readonly Point[] {
  const { card, block } = from;
  const right = card.x + card.w;
  const edge = block.x + block.w;
  const start = { x: right, y: middle(card) };
  if (right + block.gutter / 2 >= edge) return [start];
  const y = gutterBeside(from);
  return [start, { x: right + block.gutter / 2, y: start.y }, { x: right + block.gutter / 2, y }, { x: edge, y }];
}

function wayIn(to: Placed): readonly Point[] {
  const { card, block } = to;
  const end = { x: card.x, y: middle(card) };
  if (card.x - block.gutter / 2 <= block.x) return [end];
  const y = gutterBeside(to);
  return [{ x: block.x, y }, { x: card.x - block.gutter / 2, y }, { x: card.x - block.gutter / 2, y: end.y }, end];
}

const CROSSING_POINTS = 9;

/** The bend over the open room between two stages; no two of them wander the same way. */
function crossing(from: Point, to: Point): readonly Point[] {
  const wander = Math.min(12, (to.x - from.x) * 0.1);
  const turn = from.y * 0.37 + to.y * 0.11;
  return Array.from({ length: CROSSING_POINTS }, (_, index) => {
    const part = (index + 1) / (CROSSING_POINTS + 1);
    const eased = part * part * (3 - 2 * part);
    const aside = Math.sin(part * Math.PI) * Math.sin(part * 7 + turn) * wander;
    return { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * eased + aside };
  });
}
