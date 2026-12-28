import type { CSSProperties, ReactNode } from "react";

import type { BackgroundScreen } from "../../lib/background/motion";

export interface OnScreen {
  readonly screen: BackgroundScreen;
}

/** A small picture with its middle at x, y. `motion` says how it moves. */
export function Light({ x, y, half, motion, children }: { readonly x: number; readonly y: number; readonly half: number; readonly motion: CSSProperties; readonly children: ReactNode }) {
  return (
    <i className="backgroundLight" style={{ "--x": x, "--y": y, "--half": half, ...motion } as CSSProperties}>
      <svg viewBox={squareOf(half)}>{children}</svg>
    </i>
  );
}

/** A square with nought in its middle. */
const squareOf = (half: number): string => `${-half} ${-half} ${2 * half} ${2 * half}`;

/**
 * Where the things of a theme of the store lie: its pictures are 1536 wide and 791 high, and a dark layer lies over
 * them (`--scrim`). It lies under the things, so each colour here has as much of the layer's own in it: it comes to the same.
 */
export function ThemePlane({ colours, children }: { readonly colours: Readonly<Record<`--${string}`, string>>; readonly children: ReactNode }) {
  const seen = Object.entries(colours).map(([name, colour]) => [name, `color-mix(in srgb, ${colour}, rgb(var(--overlay-rgb)) calc(var(--scrim) * 100%))`]);
  return (
    <div className="backgroundPlane" style={Object.fromEntries(seen) as CSSProperties}>
      {children}
    </div>
  );
}

/** The same as the last step of a filter, for what has not one plain colour: as much of the dark layer over `over`, there where it has something. */
export function DarkOver({ over }: { readonly over: string }) {
  return (
    <>
      <feFlood style={{ floodColor: "rgb(var(--overlay-rgb))", floodOpacity: "var(--scrim)" }} />
      <feComposite in2={over} operator="atop" colorInterpolationFilters="sRGB" />
    </>
  );
}

export const THEME_HIGH = 791;

/** Goes straight down by so much (up, if it is less than nought) and begins again. `begins` before nought: it is on its way already. */
export const runs = (down: number, takes: number, begins: number): CSSProperties => ({ "--down": down, animation: `runs ${takes}s linear ${begins}s infinite` }) as CSSProperties;
