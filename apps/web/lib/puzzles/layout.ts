/** Where everything stands on the stage, in pixels of the stage as it is drawn. The window scales it as a whole. */

/** A tile's place: the middle of its foot, and its width. */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly w: number;
}

export interface Column {
  readonly x: number;
  readonly w: number;
  /** How far its top is over the platform, once it has risen. */
  readonly high: number;
}

/** The size of the game's own tile (`.dominoTile`), which is only made smaller or larger as a whole. */
export const TILE = { w: 80, h: 144 } as const;
export const highOf = (w: number): number => (w * TILE.h) / TILE.w;

interface Row {
  readonly y: number;
  readonly w: number;
  readonly pitch: number;
}

export interface Stage {
  readonly picture: "stage" | "stage-tall";
  readonly w: number;
  readonly h: number;
  /** The line on which the hand and the columns stand. */
  readonly shelf: number;
  /** The trick while it is asked what to play, and then, small, over the answer. */
  readonly trick: Row & { /** So far under its tiles the names and bids of the players reach. */ readonly names: number };
  readonly told: Row;
  readonly answer: { readonly w: number; readonly pitch: number; readonly room: number; readonly low: number; readonly high: number; readonly cap: number };
  /** Once the day is over: the columns `w` wide and `pitch` apart, the middle ones `rise` higher, each with a tile, and one light behind all. */
  readonly done: { readonly w: number; readonly pitch: number; readonly high: number; readonly rise: number; readonly tile: number; readonly light: { readonly w: number; readonly over: number } };
  readonly handSpots: (canPlay: readonly boolean[]) => Spot[];
}

/** `count` beside each other about `middle`, as far apart as they like, or as `room` lets them. */
const inRow = (nth: number, count: number, middle: number, pitch: number, room: number): number => middle + (nth - (count - 1) / 2) * Math.min(pitch, room / count);

const WIDE = { w: 720, shelf: 489, hand: { w: 78, pitch: 88, room: 500 } } as const;
const TALL = { w: 366, shelf: 455, hand: { w: 74, pitch: 92, room: 284 }, behind: { w: 36, pitch: 44, room: 270, over: 138 }, twoRows: { w: 54, pitch: 64, room: 290, gap: 9 } } as const;

/** On a phone so many tiles that may be played have room in front; more of them make two rows of the whole hand. */
const IN_FRONT = 4;

export const STAGES = {
  wide: {
    picture: "stage",
    w: WIDE.w,
    h: 548,
    shelf: WIDE.shelf,
    trick: { y: 250, w: 74, pitch: 92, names: 62 },
    told: { y: 134, w: 32, pitch: 41 },
    answer: { w: 68, pitch: 118, room: 500, low: 104, high: 226, cap: 102 },
    done: { w: 112, pitch: 150, high: 134, rise: 44, tile: 88, light: { w: 640, over: 236 } },
    handSpots: (canPlay) => canPlay.map((_can, nth) => standing(nth, canPlay.length, WIDE))
  },
  tall: {
    picture: "stage-tall",
    w: TALL.w,
    h: 499,
    shelf: TALL.shelf,
    trick: { y: 205, w: 54, pitch: 64, names: 42 },
    told: { y: 116, w: 28, pitch: 36 },
    answer: { w: 60, pitch: 94, room: 290, low: 92, high: 208, cap: 86 },
    done: { w: 88, pitch: 96, high: 118, rise: 34, tile: 68, light: { w: 420, over: 200 } },
    handSpots: tallHand
  }
} as const satisfies Record<string, Stage>;

const standing = (nth: number, count: number, { w, shelf, hand }: Pick<typeof WIDE | typeof TALL, "w" | "shelf" | "hand">): Spot => ({ x: inRow(nth, count, w / 2, hand.pitch, hand.room), y: shelf, w: Math.min(hand.w, hand.room / count - 6) });

/** The tiles that may be played stand large in front, the others small behind them. */
function tallHand(canPlay: readonly boolean[]): Spot[] {
  const playable = canPlay.filter(Boolean).length;
  if (playable > IN_FRONT) return twoRows(canPlay.length);
  const { w, shelf, behind } = TALL;
  let [front, back] = [0, 0];
  return canPlay.map((can) => (can ? standing(front++, playable, TALL) : { x: inRow(back++, canPlay.length - playable, w / 2, behind.pitch, behind.room), y: shelf - behind.over, w: behind.w }));
}

function twoRows(count: number): Spot[] {
  const { w: whole, shelf, twoRows: { w, pitch, room, gap } } = TALL;
  const back = Math.floor(count / 2);
  return Array.from({ length: count }, (_none, nth) =>
    nth < back ? { x: inRow(nth, back, whole / 2, pitch, room), y: shelf - highOf(w) - gap, w } : { x: inRow(nth - back, count - back, whole / 2, pitch, room), y: shelf, w }
  );
}

/** The tiles of the trick, and the places that are still empty. */
export const trickSpots = (count: number, { y, w, pitch }: Row, stage: Stage): Spot[] => Array.from({ length: count }, (_none, nth) => ({ x: inRow(nth, count, stage.w / 2, pitch, stage.w), y, w }));

/** So far the buttons with the two numbers of a tile, 44 px high (puzzles.css), reach over it. */
const NUMBERS_OVER = 38;

/** The middle and the top of those buttons: at the head of the tile, and never over what the players have bid. */
export const numbersAt = ({ x, y, w }: Spot, { trick }: Stage): { readonly x: number; readonly y: number } => ({ x, y: Math.max(y - highOf(w) - NUMBERS_OVER, trick.y + trick.names) });

/** As high as the points of each: the lowest is where a tile brings nothing, or where the worst one stands that costs some. */
export function columnsOf(points: readonly number[], { w, answer }: Stage): Column[] {
  const least = Math.min(0, ...points);
  const most = Math.max(least + 1, ...points);
  const pitch = Math.min(answer.pitch, answer.room / points.length);
  return points.map((one, nth) => ({ x: inRow(nth, points.length, w / 2, answer.pitch, answer.room), w: Math.min(answer.cap, pitch - 4), high: answer.low + ((answer.high - answer.low) * (one - least)) / (most - least) }));
}

/** Where the tile on it stands: on the middle of the plate, which is seen a little from above. */
export const onPlate = (column: Column): number => column.high - column.w * 0.19;

/** The tile on a column. `isRisen`: else it stands on the platform, where the column will come up. */
export function onColumn(column: Column, isRisen: boolean, { shelf, answer }: Stage): Spot {
  return { x: column.x, y: shelf - (isRisen ? onPlate(column) : 0), w: Math.min(answer.w, (column.w + 4) * 0.74) };
}

/** The best tiles of a day stand beside each other, those between the outer two higher. */
export const doneColumns = (count: number, { w: whole, done: { w, pitch, high, rise } }: Stage): Column[] =>
  Array.from({ length: count }, (_none, nth) => ({ x: inRow(nth, count, whole / 2, pitch, whole), w, high: high + (nth > 0 && nth < count - 1 ? rise : 0) }));
