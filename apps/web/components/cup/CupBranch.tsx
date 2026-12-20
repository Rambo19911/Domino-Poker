"use client";

import type { CSSProperties } from "react";

import type { BranchView } from "../../lib/cup/branchView";
import type { BranchPlace } from "../LobbyWheel";
import { CUP_EMBLEM_SRC } from "../../lib/cup/emblem";
import type { CupTexts } from "../../lib/cup/texts";

import { clockText, Countdown } from "./Countdown";

/**
 * The plate of the cup's branch at each width of the desktop lobby, in the
 * wheel's own units (its box is 500 by 500, its centre 250, 250): where the
 * plate's centre is and how big it is. One table: the drawing and the button's
 * box both come from it, and `cup.css` only says which size a width uses.
 */
const PLATES = [
  { size: "wide", cx: -98, r: 80 },
  { size: "narrow", cx: -78, r: 62 },
  { size: "tight", cx: -51, r: 45 }
] as const;

const CENTRE = 250;
/** Half of the arc the dotted orbit is drawn over, in degrees. */
const ORBIT_HALF_ARC = (32 * Math.PI) / 180;
/** Where the shaft starts: under the edge of the central logo. */
const SHAFT_START = 140;

const percent = (units: number): string => `${(units / 5).toFixed(2)}%`;

/** The button's box for every size, as custom properties the style sheet picks from. */
const BOXES = Object.fromEntries(
  PLATES.flatMap((plate) => [
    [`--cup-${plate.size}-x`, percent(plate.cx - plate.r)],
    [`--cup-${plate.size}-y`, percent(CENTRE - plate.r)],
    [`--cup-${plate.size}-d`, percent(plate.r * 2)]
  ])
) as CSSProperties;

interface BranchProps {
  readonly view: BranchView;
  readonly t: CupTexts;
  /** The server's clock. */
  readonly now: () => number;
  readonly onOpen: () => void;
}

/** The cup's branch where the lobby draws it. */
export function CupBranch({ place, ...props }: BranchProps & { readonly place: BranchPlace }) {
  return place === "wheel" ? <CupWheelBranch {...props} /> : <CupCompactBranch {...props} />;
}

/** The branch on the desktop wheel: a plate on the wheel's orbit, joined to its centre by a shaft. */
function CupWheelBranch(props: BranchProps) {
  return (
    <>
      <svg className="cupBranchArt" viewBox="0 0 500 500" aria-hidden="true">
        <defs>
          <linearGradient id="cup-orbit-fade" x1="0" y1="0" x2="0" y2="1">
            <stop className="cupOrbitEnd" offset="0" />
            <stop className="cupOrbitMiddle" offset="0.5" />
            <stop className="cupOrbitEnd" offset="1" />
          </linearGradient>
        </defs>
        {PLATES.map((plate) => {
          const orbit = CENTRE - plate.cx;
          const x = (CENTRE - orbit * Math.cos(ORBIT_HALF_ARC)).toFixed(1);
          const rise = orbit * Math.sin(ORBIT_HALF_ARC);
          const shaftEnd = Math.min(-2, plate.cx + plate.r + 9);
          return (
            <g key={plate.size} data-size={plate.size} style={{ "--cup-run": `${shaftEnd - SHAFT_START}px` } as CSSProperties}>
              <path
                className="cupOrbit"
                d={`M ${x} ${(CENTRE + rise).toFixed(1)} A ${orbit} ${orbit} 0 0 1 ${x} ${(CENTRE - rise).toFixed(1)}`}
              />
              <line className="cupShaft" x1={SHAFT_START} y1={CENTRE} x2={shaftEnd} y2={CENTRE} />
              <circle className="cupSpark" cx={SHAFT_START} cy={CENTRE} r="2.6" />
              <circle className="cupPlate" cx={plate.cx} cy={CENTRE} r={plate.r} />
              <circle className="cupPlateRing" cx={plate.cx} cy={CENTRE} r={plate.r - 9} />
            </g>
          );
        })}
      </svg>
      <BranchButton {...props} className="cupBranch cupBranchWheel" style={BOXES} />
    </>
  );
}

/** The branch of the compact lobby: a small plate beside the logo, its words under it. */
function CupCompactBranch(props: BranchProps) {
  return <BranchButton {...props} className="cupBranch cupBranchCompact" />;
}

function BranchButton({
  view,
  t,
  now,
  onOpen,
  className,
  style
}: BranchProps & { readonly className: string; readonly style?: CSSProperties }) {
  return (
    <button
      className={className}
      style={style}
      type="button"
      data-cup-branch=""
      data-live={view.live || undefined}
      aria-label={view.spoken}
      onClick={onOpen}
    >
      <span className="cupBranchBg">
        <img src={CUP_EMBLEM_SRC} alt="" draggable={false} />
      </span>
      <span className="cupBranchText" aria-hidden="true">
        <span className="cupBranchValue" data-word={view.value.kind === "text" || undefined}>
          {view.live ? <i className="cupLiveDot" /> : null}
          {view.value.kind === "text" ? (
            view.value.text
          ) : (
            <Countdown until={view.value.until} now={now}>
              {(parts) => clockText(parts, (days) => t("daysShort", { days }))}
            </Countdown>
          )}
        </span>
      </span>
    </button>
  );
}
