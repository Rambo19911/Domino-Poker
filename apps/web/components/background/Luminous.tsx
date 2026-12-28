import type { CSSProperties } from "react";

import { runs, THEME_HIGH, type OnScreen } from "./parts";

/** Streaks of light that run down the ten lines of the picture, each at a pace of its own. */
export function Luminous({ screen }: OnScreen) {
  return (
    <div className="backgroundPlane">
      <Glow />
      {STREAKS[screen].map(([colour, takes, begins], nth) => (
        <i key={nth} className="backgroundPiece" style={{ ...boxAt(FIRST_LINE + nth * APART), ...runs(THEME_HIGH + LONG, takes, begins) }}>
          <svg viewBox={`${-GLOWS} ${-GLOWS} ${2 * GLOWS} ${LONG}`}>
            <path d="M0 0L-1 158.2A1 1 0 0 0 1 158.2Z" fill={colour} filter="url(#luminousGlow)" />
          </svg>
        </i>
      ))}
    </div>
  );
}

/** So far round a streak its glow is seen; there it is cut off. */
const GLOWS = 6;
/** A streak with its glow. */
const LONG = 170.2;
const FIRST_LINE = 296.727;
const APART = 104.727;

/** Where a streak begins: over the top of the picture. */
const boxAt = (line: number) => ({ "--x": Number((line - GLOWS).toFixed(3)), "--y": -LONG - GLOWS, "--wide": 2 * GLOWS, "--high": LONG }) as CSSProperties;

/** The streak, under it a darker and thicker one that is a little blurred, under both its light. Then the dark layer that lies over the picture (`--scrim`). */
function Glow() {
  return (
    <svg width={0} height={0}>
      <filter id="luminousGlow" filterUnits="userSpaceOnUse" x={-GLOWS} y={-GLOWS} width={2 * GLOWS} height={LONG}>
        <feGaussianBlur stdDeviation={5} result="light" />
        <feMorphology in="SourceGraphic" operator="dilate" radius={1.25} />
        <feComponentTransfer result="thick">
          <feFuncR type="linear" slope={0.33} />
          <feFuncG type="linear" slope={0.33} />
          <feFuncB type="linear" slope={0.33} />
        </feComponentTransfer>
        <feGaussianBlur in="thick" stdDeviation={2.5} result="edge" />
        <feMerge result="streak">
          <feMergeNode in="light" />
          <feMergeNode in="edge" />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
        <feFlood style={{ floodColor: "rgb(var(--overlay-rgb))", floodOpacity: "var(--scrim)" }} result="dark" />
        <feComposite in="dark" in2="streak" operator="atop" colorInterpolationFilters="sRGB" />
      </filter>
    </svg>
  );
}

/** From the first line on the left: the streak's colour, how long it takes, and when it begins. */
const STREAKS: Readonly<Record<OnScreen["screen"], readonly (readonly [colour: string, takes: number, begins: number])[]>> = {
  lobby: [
    ["#dae4bf", 1.11, -0.33], ["#fac090", 3.33, -3.03], ["#c0f6d2", 3.33, -2.36], ["#c0f6d2", 1.11, -0.52], ["#fac090", 1.11, -0.27],
    ["#ffffcb", 3.33, -0.53], ["#fac090", 1.67, -0.58], ["#c0f6d2", 1.11, -0.26], ["#ffffcb", 1.11, -0.2], ["#ffffcb", 1.11, -0.08]
  ],
  "mp-lobby": [
    ["#222", 1.67, -1.12], ["#ffc20e", 1.11, -0.1], ["#007cc0", 3.33, -0.91], ["#ce181e", 1.67, -1.37], ["#222", 1.11, -0.84],
    ["#49c0b6", 1.67, -0.25], ["#222", 3.33, -1.45], ["#222", 3.33, -2.7], ["#49c0b6", 1.11, -0.94], ["#49c0b6", 3.33, -2.48]
  ],
  "sp-room": [
    ["#00acee", 25, -16.71], ["#cecece", 16.67, -1.43], ["#543729", 50, -13.67], ["#2baf2b", 25, -20.56], ["#00acee", 16.67, -12.58],
    ["#ef5734", 25, -3.73], ["#00acee", 50, -21.7], ["#00acee", 50, -40.48], ["#ef5734", 16.67, -14.12], ["#ef5734", 50, -37.29]
  ],
  "mp-room": [
    ["#8e43e7", 25, -16.71], ["#1cc7d0", 16.67, -1.43], ["#ffc168", 50, -13.67], ["#b84592", 25, -20.56], ["#3369e7", 16.67, -12.58],
    ["#00aeff", 25, -3.73], ["#8e43e7", 50, -21.7], ["#3369e7", 50, -40.48], ["#00aeff", 16.67, -14.12], ["#003666", 50, -37.29]
  ]
};
