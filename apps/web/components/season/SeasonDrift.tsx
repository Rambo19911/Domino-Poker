import type { SeasonId } from "@domino-poker/shared";
import type { CSSProperties, ReactNode } from "react";

import { SeasonGlyph } from "../shop/SeasonGlyph";

/** With more it is a storm, and hides what it falls behind. */
const MOST = 24;

/** Two pictures. Each holds one piece twice, side by side, in two lights. */
type Pictures = readonly [string, string];

/** The pictures of what falls, a line for each season. A season without them has plain shapes. */
const PICTURES: Readonly<Partial<Record<SeasonId, Pictures>>> = {
  winter: ["/assets/seasons/winter/drift-1.avif", "/assets/seasons/winter/drift-2.avif"],
  spring: ["/assets/seasons/spring/drift-1.avif", "/assets/seasons/spring/drift-2.avif"]
};

/**
 * What falls in a season: snow, petals, seeds or leaves, over the whole of the place it is
 * put in and behind what stands there. The place needs `position: relative; isolation: isolate`.
 * Where nothing may move, the pieces hang where they are.
 */
export function SeasonDrift({ season, amount, pictures = PICTURES[season] }: {
  readonly season: SeasonId;
  /** How many pieces; never more than 24. */
  readonly amount: number;
  /** In place of the season's own. */
  readonly pictures?: Pictures | undefined;
}) {
  return (
    <div className="seasonDrift" data-season={season} data-plain={pictures === undefined ? "" : undefined} aria-hidden="true">
      {Array.from({ length: Math.min(amount, MOST) }, (_, at) => (
        <span key={at} className="driftPiece" style={{ ...motion(at), ...(pictures === undefined ? plain(season, at) : pictured(at)) } as CSSProperties}>
          {pictures === undefined ? shape(season) : <i className="driftPicture" style={{ backgroundImage: `url("${pictures[at % 2]}")` }} />}
        </span>
      ))}
    </div>
  );
}

/**
 * A number of a piece's own between two others, the same on the server and in the browser.
 * The roots of two primes have no common measure, so the eye finds no pattern in the pieces.
 * Those of 19 and 13 also place 12 and 24 pieces evenly, with none close to another.
 */
function between(at: number, prime: number, from: number, to: number): number {
  return Number((from + ((at * Math.sqrt(prime)) % 1) * (to - from)).toFixed(3));
}

/** Where a piece begins, and how it sways, spins and tilts on its way. */
const motion = (at: number) => ({
  "--x": between(at, 19, 0, 1),
  "--y": between(at, 13, 0, 1),
  "--sways": `${between(at, 2, 2.6, 4.6)}s`,
  "--spins": `${between(at, 5, 9, 17)}s`,
  "--wait": `${between(at, 23, -9, 0)}s`,
  "--way": between(at, 17, 0, 1) < 0.5 ? "normal" : "reverse",
  // Never as far as 90: a piece on its edge is gone for a moment.
  "--tilt-x": `${between(at, 29, 28, 58)}deg`,
  "--tilt-y": `${between(at, 31, 28, 58)}deg`
});

/** Every fourth piece falls near the eye. */
function pictured(at: number) {
  const near = at % 4 === 0;
  return {
    "--size": `${near ? between(at, 11, 40, 58) : between(at, 11, 15, 30)}px`,
    "--strength": near ? 1 : between(at, 3, 0.55, 0.85),
    "--falls": `${near ? between(at, 7, 13, 17) : between(at, 7, 19, 30)}s`,
    "--sway": `${near ? between(at, 37, 21, 69) : between(at, 37, 14, 46)}px`
  };
}

/** A plain shape is good only small. */
function plain(season: SeasonId, at: number) {
  const near = (at % 5) / 4;
  return {
    "--size": `${season === "autumn" ? 12 + near * 12 : 8 + near * 11}px`,
    "--strength": 0.4 + near * 0.45,
    "--falls": `${30 - near * 14}s`,
    "--sway": `${between(at, 37, 14, 46)}px`
  };
}

function shape(season: SeasonId): ReactNode {
  if (season === "summer") return <i className="driftPoint" />;
  return <i>{season === "spring" ? <Petal /> : <SeasonGlyph season={season} />}</i>;
}

function Petal() {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor">
      <path d="M12 21C5 17 4 8 9 3l3 2.5L15 3c5 5 4 14-3 18Z" />
    </svg>
  );
}
