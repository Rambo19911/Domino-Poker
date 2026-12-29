import { CREST_COLOURS, FIGURE_AT, LAUREL_AT, type CrestDesign, type CrestLayers, type Picture } from "@domino-poker/shared";

import type { Tone } from "./pieces";

/**
 * A crest as metal, of the very parts it is drawn from: how light each of the four is and where it is, a colour of a point
 * for each, and the outline of the whole. Any crest can be struck so, and nothing of it is drawn ahead.
 */

/** Which colour of a point belongs to which part: that is also the order they are struck in. */
export const METAL = { shield: 0, pattern: 1, figure: 2, frame: 3 } as const;

export interface Metal {
  readonly side: number;
  /** How light each part is, and how much of a point it takes. */
  readonly relief: Uint8Array;
  readonly cover: Uint8Array;
  /** Red: the outline, soft at its edge. Green: the same, sharp. */
  readonly outline: Uint8Array;
  /** Blue: the light round it. The picture is so much wider than the crest: `GLOW_ROOM`. */
  readonly glow: Uint8Array;
  readonly glowSide: number;
  /** The highest and the lowest place of the outline, in parts of the side. */
  readonly head: number;
  readonly foot: number;
}
export const GLOW_ROOM = 1.7;

type Place = typeof LAUREL_AT;
const ALL: Place = { x: 0.5, y: 0.5, side: 1 };
const within = (outer: Place, { x, y, side }: Place): Place => ({ x: outer.x + (x - 0.5) * outer.side, y: outer.y + (y - 0.5) * outer.side, side: outer.side * side });

/** A part in its place: at each point of the crest's square how light it is and how much of it is there, 0 to 1. */
interface Sheet {
  readonly light: Float32Array;
  readonly cover: Float32Array;
}
const blank = (side: number): Sheet => ({ light: new Float32Array(side * side), cover: new Float32Array(side * side) });

/** Which points of a picture `from` wide lie under a point of the square, and how near the second is. */
function between(at: number, side: number, middle: number, wide: number, from: number): readonly [first: number, second: number, share: number] | null {
  const place = (((at + 0.5) / side - middle) / wide + 0.5) * from - 0.5;
  if (place <= -1 || place >= from) return null;
  const first = Math.floor(place);
  return [Math.max(0, first), Math.min(from - 1, first + 1), place - first];
}

function laid({ width, data }: Picture, side: number, { x, y, side: wide }: Place): Sheet {
  const sheet = blank(side);
  const across = Array.from({ length: side }, (_, at) => between(at, side, x, wide, width));
  for (let row = 0; row < side; row += 1) {
    const down = between(row, side, y, wide, width);
    if (down === null) continue;
    for (let column = 0; column < side; column += 1) {
      const over = across[column]!;
      if (over !== null) readPoint(sheet, row * side + column, data, width, over, down);
    }
  }
  return sheet;
}

/** Out of the four nearest points, each as much as it covers. */
function readPoint(sheet: Sheet, to: number, data: Picture["data"], width: number, across: readonly [number, number, number], down: readonly [number, number, number]): void {
  let [light, cover] = [0, 0];
  for (let nth = 0; nth < 4; nth += 1) {
    const [isRight, isLower] = [nth & 1, nth >> 1];
    const share = (isRight ? across[2] : 1 - across[2]) * (isLower ? down[2] : 1 - down[2]);
    const from = (down[isLower]! * width + across[isRight]!) * 4;
    const has = (share * data[from + 3]!) / 255;
    cover += has;
    light += (has * (0.35 * data[from]! + 0.5 * data[from + 1]! + 0.15 * data[from + 2]!)) / 255;
  }
  sheet.cover[to] = cover;
  sheet.light[to] = cover > 0 ? light / cover : 0;
}

/** Both sheets are written anew by these: they belong to whoever asks. */
const alter = (sheet: Sheet, how: (light: number, cover: number, at: number) => readonly [light: number, cover: number]): Sheet => {
  for (let at = 0; at < sheet.cover.length; at += 1) [sheet.light[at], sheet.cover[at]] = how(sheet.light[at]!, sheet.cover[at]!, at);
  return sheet;
};
/** What is seen of a part only where another one is. */
const cutTo = (sheet: Sheet, cover: Float32Array): Sheet => alter(sheet, (light, own, at) => [light, own * cover[at]!]);
const over = (above: Sheet, below: Sheet): Sheet =>
  alter(above, (light, cover, at) => {
    const under = below.cover[at]! * (1 - cover);
    const all = cover + under;
    return [all > 0 ? (light * cover + below.light[at]! * under) / all : 0, all];
  });
const union = (covers: readonly Float32Array[]): Float32Array => covers[0]!.map((_, at) => 1 - covers.reduce((clear, cover) => clear * (1 - cover[at]!), 1));

/** Each part has its own room between dark and light, or the pattern would be a flat field and the figure a shadow on it. */
const ROOM: Readonly<Record<keyof typeof METAL, readonly [from: number, wide: number]>> = { shield: [0.05, 0.52], pattern: [0.42, 0.5], figure: [0.06, 1.16], frame: [0.05, 1.12] };

/** Puts a part into its colour of the two pictures. */
function strikeIn({ relief, cover }: Pick<Metal, "relief" | "cover">, part: keyof typeof METAL, sheet: Sheet): void {
  const [from, wide] = ROOM[part];
  for (let at = 0; at < sheet.cover.length; at += 1) {
    relief[at * 4 + METAL[part]] = Math.min(255, 255 * (from + wide * sheet.light[at]!));
    cover[at * 4 + METAL[part]] = Math.round(255 * sheet.cover[at]!);
  }
}

/** Three times the mean of the neighbours is as good as a soft lens. `radius` is in points. */
function softened(points: Float32Array, side: number, radius: number): Float32Array {
  let from = points;
  for (let pass = 0; pass < 6; pass += 1) from = meanOf(from, side, radius, pass % 2 === 0);
  return from;
}

function meanOf(from: Float32Array, side: number, radius: number, isAcross: boolean): Float32Array {
  const to = new Float32Array(from.length);
  const [step, jump] = isAcross ? [1, side] : [side, 1];
  const last = side - 1;
  for (let line = 0; line < side; line += 1) {
    const first = line * jump;
    let sum = 0;
    for (let near = -radius; near <= radius; near += 1) sum += from[first + Math.min(last, Math.max(0, near)) * step]!;
    for (let at = 0; at < side; at += 1) {
      to[first + at * step] = sum / (2 * radius + 1);
      sum += from[first + Math.min(last, at + radius + 1) * step]! - from[first + Math.max(0, at - radius) * step]!;
    }
  }
  return to;
}

function outlineOf(whole: Float32Array, side: number): Uint8Array {
  const round = softened(whole, side, Math.max(1, Math.round(side / 102)));
  const outline = new Uint8Array(whole.length * 4);
  for (let at = 0; at < whole.length; at += 1) {
    outline[at * 4] = 255 * round[at]!;
    outline[at * 4 + 1] = Math.round(255 * whole[at]!);
  }
  return outline;
}

/** Small: a light has no edges. */
function glowOf(whole: Float32Array, side: number, glowSide: number): Uint8Array {
  const wide = new Float32Array(glowSide * glowSide);
  const place = (at: number): number => Math.floor((((at + 0.5) / glowSide - 0.5) * GLOW_ROOM + 0.5) * side);
  for (let row = 0; row < glowSide; row += 1)
    for (let column = 0; column < glowSide; column += 1) {
      const [x, y] = [place(column), place(row)];
      if (Math.min(x, y) >= 0 && Math.max(x, y) < side) wide[row * glowSide + column] = whole[y * side + x]!;
    }
  const [near, far] = [3, 9].map((radius) => softened(wide, glowSide, Math.max(1, Math.round((radius * glowSide) / 128))));
  const glow = new Uint8Array(wide.length * 4);
  for (let at = 0; at < wide.length; at += 1) {
    glow[at * 4 + 2] = 255 * Math.min(1, 0.55 * near![at]! + 0.6 * far![at]!);
    glow[at * 4 + 3] = 255;
  }
  return glow;
}

/** The first and the last row in which there is something. */
function heightOf(whole: Float32Array, side: number): Pick<Metal, "head" | "foot"> {
  const rows = Array.from({ length: side }, (_, row) => whole.subarray(row * side, (row + 1) * side).some((cover) => cover > 0.5));
  return { head: rows.indexOf(true) / side, foot: (rows.lastIndexOf(true) + 1) / side };
}

/**
 * Some 60 ms of work, in steps between which the page goes on. `null`: `isOver` said meanwhile that nobody waits for it.
 * The parts are those of `drawnCrest`: they must be squares of one size, but for what is left out.
 */
export async function castMetal({ shield, pattern, figure, frame, laurel }: CrestLayers<Picture>, { shield: shape }: CrestDesign, isOver: () => boolean): Promise<Metal | null> {
  const side = shield.light.width;
  const inner = laurel === null ? ALL : LAUREL_AT;
  const metal = { relief: new Uint8Array(side * side * 4), cover: new Uint8Array(side * side * 4) };
  const sheets = {} as Record<keyof typeof METAL, Sheet>;
  let whole: Float32Array = new Float32Array();
  let outline: Uint8Array = new Uint8Array();
  const steps: readonly (() => void)[] = [
    // Of an enamel metal has only what shines on it: the light under that is there for its colour.
    () => strikeIn(metal, "shield", (sheets.shield = laid(shield.gloss, side, inner))),
    () => pattern !== null && strikeIn(metal, "pattern", cutTo(laid(pattern.gloss, side, inner), sheets.shield.cover)),
    () => (sheets.frame = laid(frame, side, inner)),
    // A figure never reaches out of the crest.
    () => strikeIn(metal, "figure", (sheets.figure = cutTo(laid(figure, side, within(inner, FIGURE_AT[shape])), union([sheets.shield.cover, sheets.frame.cover])))),
    () => strikeIn(metal, "frame", laurel === null ? sheets.frame : over(sheets.frame, laid(laurel, side, ALL))),
    () => (whole = union([sheets.shield.cover, sheets.figure.cover, sheets.frame.cover])),
    () => (outline = outlineOf(whole, side))
  ];
  for (const step of steps) {
    step();
    await new Promise((go) => setTimeout(go));
    if (isOver()) return null;
  }
  const glowSide = side / 4;
  return { side, ...metal, outline, glow: glowOf(whole, side, glowSide), glowSide, ...heightOf(whole, side) };
}

/** As bright as this at least: a black team would have no light. */
const DIMMEST = 0.7;

/** The light a team gives: the colour of its field. */
export function toneOf({ ground }: CrestDesign): Tone {
  const [red, green, blue] = CREST_COLOURS[ground];
  const most = Math.max(red, green, blue);
  const by = Math.max(1, (DIMMEST * 255) / most) / 255;
  return [red * by, green * by, blue * by];
}
