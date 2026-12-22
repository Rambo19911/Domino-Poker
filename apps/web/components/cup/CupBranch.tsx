"use client";

import type { CSSProperties } from "react";

import type { BranchView } from "../../lib/cup/branchView";
import type { BranchPlace } from "../LobbyWheel";
import { branchDrawings, plateBox, WHEEL_CENTRE } from "../wheelBranch";
import { CUP_EMBLEM_SRC } from "../../lib/cup/emblem";
import type { CupTexts } from "../../lib/cup/texts";

import { clockText, Countdown } from "../Countdown";

/** The cup's branch grows out of the wheel's left side. */
const DRAWINGS = branchDrawings("left");

/** The button's box for every size, as custom properties the style sheet picks from. */
const BOXES: CSSProperties = Object.assign({}, ...DRAWINGS.map((plate) => plateBox(`cup-${plate.size}`, plate.cx, WHEEL_CENTRE, plate.r)));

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
        {DRAWINGS.map((plate) => (
          <g key={plate.size} data-size={plate.size} style={{ "--cup-run": `${plate.shaftEnd - plate.shaftStart}px` } as CSSProperties}>
            <path className="cupOrbit" d={plate.orbit} />
            <line className="cupShaft" x1={plate.shaftStart} y1={WHEEL_CENTRE} x2={plate.shaftEnd} y2={WHEEL_CENTRE} />
            <circle className="cupSpark" cx={plate.shaftStart} cy={WHEEL_CENTRE} r="2.6" />
            <circle className="cupPlate" cx={plate.cx} cy={WHEEL_CENTRE} r={plate.r} />
            <circle className="cupPlateRing" cx={plate.cx} cy={WHEEL_CENTRE} r={plate.ringR} />
          </g>
        ))}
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
