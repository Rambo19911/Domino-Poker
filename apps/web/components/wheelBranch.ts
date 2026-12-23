import type { CSSProperties } from "react";

/**
 * Where a branch of the lobby's wheel is drawn, in the wheel's own units (its
 * box is 500 by 500, its centre 250, 250). One table for every branch: the
 * left one and the right one are mirror images, so the two sides can not drift
 * apart. The style sheets only say which size a width uses.
 */

/** The side of the wheel a branch grows out of. */
export type BranchSide = "left" | "right";

/** How far from the wheel's centre a plate's centre is, and how big the plate is, at each width. */
const SIZES = [
  { size: "wide", reach: 348, r: 80 },
  { size: "narrow", reach: 328, r: 62 },
  { size: "tight", reach: 301, r: 45 }
] as const;

export type BranchSize = (typeof SIZES)[number]["size"];

export const WHEEL_CENTRE = 250;
/** Half of the arc the dotted orbit is drawn over, in degrees. */
const ORBIT_HALF_ARC = (32 * Math.PI) / 180;
/** Where the shaft starts: under the edge of the central logo. */
const SHAFT_START = 110;
/** The shaft stops this short of the plate, and never inside the wheel's rim. */
const SHAFT_GAP = 9;
const SHAFT_LEAST = 252;
/** The plate's inner ring is this much smaller than the plate. */
const RING_INSET = 9;

export interface BranchDrawing {
  readonly size: BranchSize;
  /** The plate's centre and radius. */
  readonly cx: number;
  readonly r: number;
  readonly ringR: number;
  /** The shaft from under the logo to the plate, along the wheel's axis. */
  readonly shaftStart: number;
  readonly shaftEnd: number;
  /** The dotted orbit the plate sits on. */
  readonly orbit: string;
}

/** Which way a side grows from the wheel's centre along its axis. */
const OUTWARD = { left: -1, right: 1 } as const satisfies Record<BranchSide, number>;

/** A branch's drawing at every size, for one side of the wheel. */
export function branchDrawings(side: BranchSide): readonly BranchDrawing[] {
  const out = OUTWARD[side];
  return SIZES.map(({ size, reach, r }) => {
    const x = (WHEEL_CENTRE + out * reach * Math.cos(ORBIT_HALF_ARC)).toFixed(1);
    // Both orbits are drawn clockwise: the left one from its lower end, the right one from its upper end.
    const from = -out * reach * Math.sin(ORBIT_HALF_ARC);
    return {
      size,
      cx: WHEEL_CENTRE + out * reach,
      r,
      ringR: r - RING_INSET,
      shaftStart: WHEEL_CENTRE + out * SHAFT_START,
      shaftEnd: WHEEL_CENTRE + out * Math.max(SHAFT_LEAST, reach - r - SHAFT_GAP),
      orbit: `M ${x} ${(WHEEL_CENTRE + from).toFixed(1)} A ${reach} ${reach} 0 0 1 ${x} ${(WHEEL_CENTRE - from).toFixed(1)}`
    };
  });
}

/** A length in the wheel's units as a share of the wheel's box. */
export const wheelPercent = (units: number): string => `${(units / 5).toFixed(2)}%`;

/**
 * The box of a round button whose centre is `(cx, cy)` in the wheel's units, as
 * the custom properties `--<name>-x`, `-y` and `-d` a style sheet picks from.
 */
export function plateBox(name: string, cx: number, cy: number, r: number): CSSProperties {
  return {
    [`--${name}-x`]: wheelPercent(cx - r),
    [`--${name}-y`]: wheelPercent(cy - r),
    [`--${name}-d`]: wheelPercent(r * 2)
  } as CSSProperties;
}

/**
 * How far a plate moves along its orbit, in degrees, where the wheel's axis is
 * another branch's: the arena stands this much under the cup.
 */
export const ORBIT_STEP_DEGREES = 35;

/** A plate's centre, moved along its orbit from the wheel's axis: down the window by `degrees`, on either side of the wheel. */
export function loweredCentre(cx: number, degrees: number): { readonly cx: number; readonly cy: number } {
  const reach = cx - WHEEL_CENTRE;
  const turn = (degrees * Math.PI) / 180;
  return { cx: WHEEL_CENTRE + reach * Math.cos(turn), cy: WHEEL_CENTRE + Math.abs(reach) * Math.sin(turn) };
}
