import { CREST_COLOURS, CREST_PARTS, type CrestDesign } from "./crest.js";

/**
 * How a crest is put together, once for the server and the page: both draw the same picture. It asks for nothing but numbers:
 * red, green, blue and cover of each point, 0 to 255, the colour not multiplied by its cover. The server has them from
 * `sharp(file).ensureAlpha().raw()`, the page from `getImageData`.
 */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray | Uint8Array;
}

/** A field or its pattern: what light does to its colour, and what shines on it. */
export interface Enamel<Layer> {
  readonly light: Layer;
  readonly gloss: Layer;
}

/** What a crest is made of. */
export interface CrestLayers<Layer> {
  readonly shield: Enamel<Layer>;
  /** Null: the field is plain. */
  readonly pattern: Enamel<Layer> | null;
  readonly figure: Layer;
  readonly frame: Layer;
  /** Stands round the crest in its frame. */
  readonly laurel: Layer | null;
}

type Colour = readonly [red: number, green: number, blue: number];

/** The number of a part's file: that of the first in its list, and on from there. */
const fileOf = (list: readonly string[], first: number, name: string): string => `T${String(first + list.indexOf(name)).padStart(2, "0")}-${name}`;

/**
 * The files of a crest in `/assets/teams/crest/`, without their ending `.webp`. `small`: the copies of 512 px, for the page.
 * Frames and the pattern "border" follow the outline, so each shield has its own: they end with its name, only the first
 * shield's end without one. A laurel stands round the crest in its gold frame.
 */
export function crestFiles({ shield, pattern, figure, frame }: CrestDesign, small = false): CrestLayers<string> {
  const { shield: shields, pattern: patterns, figure: figures, frame: frames } = CREST_PARTS;
  const end = small ? "-512" : "";
  const own = shield === shields[0] ? "" : `-${shield}`;
  const enamelOf = (name: string): Enamel<string> => ({ light: `${name}-light${end}`, gloss: `${name}-gloss${end}` });
  return {
    shield: enamelOf(fileOf(shields, 1, shield)),
    pattern: pattern === "plain" ? null : enamelOf(fileOf(patterns, 9, pattern) + (pattern === "border" ? own : "")),
    figure: fileOf(figures, 21, figure) + end,
    frame: fileOf(frames, 45, frame === "laurel" ? "gold" : frame) + own + end,
    laurel: frame === "laurel" ? fileOf(frames, 45, frame) + end : null
  };
}

/** Where a picture stands in another: its middle and its side, in parts of the other's side. */
interface Place {
  readonly x: number;
  readonly y: number;
  readonly side: number;
}

/** Where a figure stands on each shield. All figures have the same room inside their pictures, so one place fits them all. */
export const FIGURE_AT: Readonly<Record<CrestDesign["shield"], Place>> = {
  heater: { x: 0.5, y: 0.509, side: 0.715 },
  round: { x: 0.5, y: 0.5, side: 0.77 },
  kite: { x: 0.5, y: 0.444, side: 0.647 },
  spanish: { x: 0.5, y: 0.491, side: 0.757 },
  french: { x: 0.5, y: 0.472, side: 0.757 },
  hexagon: { x: 0.5, y: 0.5, side: 0.729 },
  lozenge: { x: 0.5, y: 0.505, side: 0.578 },
  banner: { x: 0.5, y: 0.43, side: 0.702 }
};

/** Where the whole crest stands in a laurel. */
export const LAUREL_AT: Place = { x: 0.5, y: 0.47, side: 0.76 };

interface Canvas extends Picture {
  readonly data: Uint8ClampedArray;
}
/** Clear everywhere. What is written into it is rounded, and held between 0 and 255. */
const blank = (width: number, height: number): Canvas => ({ width, height, data: new Uint8ClampedArray(width * height * 4) });

/** The field: light x colour + shine. A pattern brings the second colour and its own light; the shield's light, shine and edge lie over both. */
export function enamel({ light, gloss }: Enamel<Picture>, pattern: Enamel<Picture> | null, ground: Colour, accent: Colour): Picture {
  const out = blank(light.width, light.height);
  for (let i = 0; i < out.data.length; i += 4) {
    const cover = light.data[i + 3]!;
    if (cover === 0) continue;
    for (let c = 0; c < 3; c += 1) {
      const colour = pattern === null ? ground[c]! : patterned(pattern.light.data, i, c, ground[c]!, accent[c]!);
      out.data[i + c] = (light.data[i + c]! * colour) / 255 + gloss.data[i + c]! + (pattern === null ? 0 : (pattern.gloss.data[i + c]! * pattern.gloss.data[i + 3]!) / 255);
    }
    out.data[i + 3] = cover;
  }
  return out;
}

/** One of the three colours of the point at `i`: the field's, with the pattern's over it as far as that covers it. */
function patterned(light: Picture["data"], i: number, c: number, ground: number, accent: number): number {
  const second = light[i + 3]! / 255;
  return ground * (1 - second) + ((accent * light[i + c]!) / 255) * second;
}

/** One picture over another, its upper left corner at x, y. `within`: it is seen only where the lower one is, whose outline stays as it was. */
export function laidOver(below: Picture, above: Picture, x: number, y: number, within = false): Picture {
  const out: Canvas = { ...below, data: new Uint8ClampedArray(below.data) };
  for (let row = 0; row < above.height; row += 1) {
    for (let column = 0; column < above.width; column += 1) {
      layPoint(out.data, ((row + y) * below.width + column + x) * 4, above.data, (row * above.width + column) * 4, within);
    }
  }
  return out;
}

function layPoint(out: Uint8ClampedArray, to: number, above: Picture["data"], from: number, within: boolean): void {
  const ground = out[to + 3]! / 255;
  const over = (above[from + 3]! / 255) * (within ? ground : 1);
  if (over === 0) return;
  const under = within ? ground - over : ground * (1 - over);
  const cover = over + under;
  for (let c = 0; c < 3; c += 1) out[to + c] = (above[from + c]! * over + out[to + c]! * under) / cover;
  out[to + 3] = cover * 255;
}

/** For each new point how much of each old one is in it. */
type Shares = readonly (readonly (readonly [at: number, share: number])[])[];

/** Catmull-Rom, as wide as the step between the new points. */
function sharesOf(from: number, to: number): Shares {
  const step = Math.max(from / to, 1);
  return Array.from({ length: to }, (_, k) => {
    const middle = ((k + 0.5) * from) / to - 0.5;
    const found: [at: number, share: number][] = [];
    for (let at = Math.ceil(middle - 2 * step); at <= middle + 2 * step; at += 1) {
      found.push([Math.min(Math.max(at, 0), from - 1), catmullRom(Math.abs(at - middle) / step)]);
    }
    const sum = found.reduce((total, [, share]) => total + share, 0);
    return found.map(([at, share]) => [at, share / sum] as const);
  });
}

const catmullRom = (t: number): number => (t < 1 ? 1.5 * t ** 3 - 2.5 * t ** 2 + 1 : -0.5 * t ** 3 + 2.5 * t ** 2 - 4 * t + 2);

/** The same picture `side` points wide. Not left to `sharp` or to the canvas: each has a filter of its own, and the two crests would differ. */
export function fitted(picture: Picture, side: number): Picture {
  return lower(narrower(picture, side), side, Math.round((picture.height * side) / picture.width));
}

/** Each row `side` points wide, its colours multiplied by their cover, which is 0 to 1: else a clear point would bring its colour along. */
function narrower({ width, height, data }: Picture, side: number): Float32Array {
  const rows = new Float32Array(side * height * 4);
  const shares = sharesOf(width, side);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < side; x += 1) {
      const to = (y * side + x) * 4;
      for (const [at, share] of shares[x]!) {
        const from = (y * width + at) * 4;
        const cover = (data[from + 3]! / 255) * share;
        for (let c = 0; c < 3; c += 1) rows[to + c]! += data[from + c]! * cover;
        rows[to + 3]! += cover;
      }
    }
  }
  return rows;
}

/** Those rows as a picture of `height` rows. */
function lower(rows: Float32Array, width: number, height: number): Picture {
  const out = blank(width, height);
  const shares = sharesOf(rows.length / (width * 4), height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const sum = [0, 0, 0, 0];
      for (const [at, share] of shares[y]!) for (let c = 0; c < 4; c += 1) sum[c]! += rows[(at * width + x) * 4 + c]! * share;
      if (sum[3]! <= 0) continue;
      const to = (y * width + x) * 4;
      for (let c = 0; c < 3; c += 1) out.data[to + c] = sum[c]! / sum[3]!;
      out.data[to + 3] = sum[3]! * 255;
    }
  }
  return out;
}

function placed(below: Picture, above: Picture, { x, y, side }: Place, within = false): Picture {
  const wide = Math.round(side * below.width);
  return laidOver(below, fitted(above, wide), Math.round(x * below.width - wide / 2), Math.round(y * below.height - wide / 2), within);
}

/** The whole crest: field, frame, figure, and all of it in the laurel, when there is one. */
export function composeCrest({ shield, pattern, frame, figure, laurel }: CrestLayers<Picture>, design: CrestDesign): Picture {
  const field = enamel(shield, pattern, CREST_COLOURS[design.ground], CREST_COLOURS[design.accent]);
  const crest = placed(laidOver(field, frame, 0, 0), figure, FIGURE_AT[design.shield], true);
  return laurel === null ? crest : placed(laurel, crest, LAUREL_AT);
}
