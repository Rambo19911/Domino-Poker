import type { Point } from "../coinFlight";
import type { Metal } from "./metal";
import { mix, soft } from "./moments";

/** Something square on the page: its upper left corner and its side. */
export type Square = Point & { readonly side: number };
export type Box = Point & { readonly width: number; readonly height: number };

/** Where the scene is played, in pixels of the page from the upper left corner of what it is drawn on. */
export interface Stage {
  readonly width: number;
  readonly height: number;
  /** The middle of the crest's picture, and its side. All in the scene is as large as this says. */
  readonly crest: Square;
  /** The top of the marble: its middle, and half of its width and of its height. */
  readonly marble: Point & { readonly wide: number; readonly high: number };
  /** Where the coins come from. */
  readonly purse: Point;
  /** The picture of the hall, or of the stand alone. */
  readonly hall: Box;
  /** The hall has walls, which give the light back. */
  readonly hasWalls: boolean;
  /** How high the highest and the lowest point of the crest's outline lie. */
  readonly top: number;
  readonly foot: number;
}

/** What is measured on the page. `art`: what stands on the marble; the marble is as large as that says. */
export interface Measured extends Pick<Stage, "width" | "height" | "purse" | "hall" | "hasWalls"> {
  readonly art: Square;
  /** Where that stood until now: it glides from there. */
  readonly from: Square | null;
}

/** As the style sheet has it (`.tmArt` in teams.css): the side of a crest, and the line where it stands. */
const CREST = { side: 0.84, foot: 0.965, ofItself: 0.97 } as const;
/** The upper side of the marble, of which it stands a little before the middle. */
const MARBLE = { wide: 0.4625, high: 0.0416, before: 0.3 } as const;

export function stageOf({ art, from: _, ...measured }: Measured, { head, foot }: Pick<Metal, "head" | "foot">): Stage {
  const [middle, side, line] = [art.x + art.side / 2, CREST.side * art.side, art.y + CREST.foot * art.side];
  const crest = { x: middle, y: line + (0.5 - CREST.ofItself) * side, side };
  const high = MARBLE.high * art.side;
  return { ...measured, crest, marble: { x: middle, y: line - MARBLE.before * high, wide: MARBLE.wide * art.side, high }, top: crest.y + (head - 0.5) * side, foot: crest.y + (foot - 0.5) * side };
}

/** So long the hall takes to its place. */
const GLIDES = 0.5;

/** How far what stands there is from its place: each point is at `x + by * its place`. */
export interface Glide extends Point {
  readonly by: number;
}
export function glideAt({ art, from }: Pick<Measured, "art" | "from">, time: number): Glide {
  const way = soft(time, 0, GLIDES);
  if (from === null || way === 1) return { x: 0, y: 0, by: 1 };
  const by = mix(from.side / art.side, 1, way);
  return { x: mix(from.x, art.x, way) - by * art.x, y: mix(from.y, art.y, way) - by * art.y, by };
}

/** The stage on its way. The purse stays where it is. */
export function glided(stage: Stage, { x, y, by }: Glide): Stage {
  if (by === 1 && x === 0 && y === 0) return stage;
  const at = <P extends Point>(point: P): P => ({ ...point, x: x + by * point.x, y: y + by * point.y });
  const { crest, marble, hall } = stage;
  return {
    ...stage,
    crest: { ...at(crest), side: by * crest.side },
    marble: { ...at(marble), wide: by * marble.wide, high: by * marble.high },
    hall: { ...at(hall), width: by * hall.width, height: by * hall.height },
    top: y + by * stage.top,
    foot: y + by * stage.foot
  };
}

/** Over the crest the coins melt, and out of there the gold pours. */
export const kettleOf = ({ crest, top }: Stage): Point => ({ x: crest.x, y: top - 0.14 * crest.side });
