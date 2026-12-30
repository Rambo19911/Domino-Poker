import type { Point } from "../slam/geometry";
import { SMALL_PICTURE } from "../victory/effects/victoryFx";

/** When what begins in Crystal Victory, in milliseconds from its first frost. Its two sounds are made to these times. */
export const AT = { frozen: 640, cracks: 1180, breaks: 1560, crest: 1740, title: 2230, name: 2330, ring: 4840, last: 4850 } as const;

/** Fast at first, and slower as it comes near. */
export const SOFT = "cubic-bezier(.2,.8,.3,1)";

/** The pane of ice, in pixels of its own. */
export const PANE = { wide: 1960, high: 1220 } as const;

/** Where the ice is struck and the crown stands, as `styles/crystal-victory.css` has it: in the middle, so far down. */
const DOWN = 0.44;

/** How the picture lies, in pixels of the page from its upper left corner. */
export interface Extent {
  readonly wide: number;
  readonly high: number;
  /** One of the effect's units (`--u`). */
  readonly unit: number;
  readonly isUpright: boolean;
  /** Less of all that flies. */
  readonly isSmall: boolean;
  /** The pane covers all of it at this size, lying on its side in an upright picture. */
  readonly pane: number;
  /** Where the ice is struck. */
  readonly struck: Point;
}

export function extentOf({ wide, high }: { readonly wide: number; readonly high: number }, unit: number): Extent {
  const isUpright = high > wide;
  const struck = { x: wide / 2, y: high * DOWN };
  const reach = 2 * Math.max(struck.y, high - struck.y);
  const [along, across] = isUpright ? [reach, wide] : [wide, reach];
  return { wide, high, unit, isUpright, isSmall: Math.min(wide, high) < SMALL_PICTURE, pane: 1.01 * Math.max(along / PANE.wide, across / PANE.high), struck };
}
