import { mouthHeight, PICTURE_SIDE, WRAPPINGS } from "./wrappings";
import type { ParcelKind } from "./parcelKind";

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** What is measured on the page, in pixels from the corner of what the opening is drawn on. */
export interface Measured {
  readonly width: number;
  readonly height: number;
  readonly phone: boolean;
  /** The middle of the lower edge of its place, and how tall a parcel is there. */
  readonly home: Point;
  readonly tall: number;
  readonly purse: Point;
}

/** Where everything is while it opens, in units of the stage it is drawn for: a window of 1366 x 768, or a phone's of 390 x 844. */
export interface Stage {
  /** The stage's corner in the window, and the window's pixels to one unit. */
  readonly left: number;
  readonly top: number;
  readonly scale: number;
  /** One hundredth of the stage's width in the window's pixels: the words are measured in it. */
  readonly hundredth: number;
  /** Where it stands and how large its picture is, in its place and where it opens. */
  readonly home: Point;
  readonly own: number;
  readonly open: Point;
  readonly size: number;
  readonly purse: Point;
  /** How far beside it its lid comes to lie, in parts of its picture. */
  readonly aside: number;
  /** The radius of a coin, and how high it flies on its way to the purse. */
  readonly coin: number;
  readonly arc: number;
}

interface Form {
  readonly width: number;
  readonly height: number;
  /** Where one that falls into the middle stands, and how large all of it is. */
  readonly middle: Point;
  readonly large: number;
  /** The picture of the small one where it opens, and how much lower than its place that is. */
  readonly small: number;
  readonly lower: number;
  readonly aside: number;
}

const COMPUTER: Form = { width: 1366, height: 768, middle: { x: 683, y: 652 }, large: 1, small: 118, lower: 49, aside: 0.53 };
/** A little to the left there, so that the lid has room beside it. */
const PHONE: Form = { width: 390, height: 844, middle: { x: 178, y: 640 }, large: 0.66, small: 92, lower: -12, aside: 0.4 };

/** The side of its picture when it is this tall: in their place all four are equally tall. */
export function ownSize(kind: ParcelKind, tall: number): number {
  const { top, low } = WRAPPINGS[kind];
  return tall / (low - top);
}

/** Where it stands in its place: all four on the same line, however far down their pictures reach. */
export function standingAt(kind: ParcelKind, home: Point, own: number): Point {
  const { low, foot } = WRAPPINGS[kind];
  return { x: home.x, y: home.y - (low - foot[1] / PICTURE_SIDE) * own };
}

export function stageOf(kind: ParcelKind, { width, height, phone, home, tall, purse }: Measured): Stage {
  const form = phone ? PHONE : COMPUTER;
  const { middle } = WRAPPINGS[kind];
  // The small one opens beside its place, so it is as large in every window.
  const scale = middle === undefined ? 1 : Math.min(width / form.width, height / form.height);
  const left = middle === undefined ? 0 : (width - form.width * scale) / 2;
  const top = middle === undefined ? 0 : (height - form.height * scale) / 2;
  const inside = ({ x, y }: Point): Point => ({ x: (x - left) / scale, y: (y - top) / scale });
  const place = inside(home);
  const own = ownSize(kind, tall / scale);
  return {
    left,
    top,
    scale,
    hundredth: (scale * form.width) / 100,
    home: standingAt(kind, place, own),
    own,
    purse: inside(purse),
    aside: form.aside,
    ...(middle === undefined
      ? { open: { x: place.x, y: place.y + form.lower }, size: form.small, coin: 14, arc: 1 }
      : { open: form.middle, size: middle * form.large, coin: 27 * Math.max(0.75, form.large), arc: form.large })
  };
}

/** The middle of its mouth where it opens. */
export const mouthOf = (kind: ParcelKind, { open, size }: Stage): Point => ({ x: open.x, y: open.y - mouthHeight(WRAPPINGS[kind], size) });
