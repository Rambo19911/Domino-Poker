"use client";

import type { CSSProperties, ReactNode } from "react";

import { ARENA_EMBLEM_SRC, ARENA_NAME } from "../../lib/boss/bossArt";
import type { BranchPlace } from "../LobbyWheel";
import { branchDrawings, loweredCentre, ORBIT_STEP_DEGREES, plateBox, WHEEL_CENTRE } from "../wheelBranch";

/** The arena's branch grows out of the wheel's left side, on the cup's orbit, one step under the cup. */
const DRAWINGS = branchDrawings("left");

/** The button's box for every size, as custom properties the style sheet picks from. */
const BOXES: CSSProperties = Object.assign(
  {},
  ...DRAWINGS.map((plate) => {
    const { cx, cy } = loweredCentre(plate.cx, ORBIT_STEP_DEGREES);
    return plateBox(`boss-${plate.size}`, cx, cy, plate.r);
  })
);

const EMBLEM = <img className="bossBranchEmblem" src={ARENA_EMBLEM_SRC} alt="" width={512} height={512} draggable={false} />;

interface BranchProps {
  /** What the button is called: the arena's name, and that a reward waits in it. */
  readonly spoken: string;
  /** A reward waits in the arena: the branch has a dot. */
  readonly dot: boolean;
  readonly onOpen: () => void;
}

/** The Boss Arena's branch where the lobby draws it: a plate on the wheel, or a small one in the row under a phone's buttons. */
export function BossBranch({ place, ...props }: BranchProps & { readonly place: BranchPlace }) {
  if (place === "wheel") return <BossWheelBranch {...props} />;
  return (
    <BranchButton {...props} className="bossBranch lobbyPlate">
      <span>{EMBLEM}</span>
    </BranchButton>
  );
}

function BossWheelBranch(props: BranchProps) {
  return (
    <>
      <svg className="bossBranchArt" viewBox="0 0 500 500" aria-hidden="true" style={{ "--boss-turn": `${-ORBIT_STEP_DEGREES}deg` } as CSSProperties}>
        <defs>
          <linearGradient id="boss-orbit-fade" x1="0" y1="0" x2="0" y2="1">
            <stop className="bossOrbitEnd" offset="0" />
            <stop className="bossOrbitMiddle" offset="0.5" />
            <stop className="bossOrbitEnd" offset="1" />
          </linearGradient>
        </defs>
        {DRAWINGS.map((plate) => (
          <g key={plate.size} data-size={plate.size}>
            <path className="bossOrbit" d={plate.orbit} />
            <line className="bossShaft" x1={plate.shaftStart} y1={WHEEL_CENTRE} x2={plate.shaftEnd} y2={WHEEL_CENTRE} />
            <circle className="bossPlate" cx={plate.cx} cy={WHEEL_CENTRE} r={plate.r} />
            <circle className="bossPlateRing" cx={plate.cx} cy={WHEEL_CENTRE} r={plate.ringR} />
          </g>
        ))}
      </svg>
      <BranchButton {...props} className="bossBranch bossBranchWheel" style={BOXES}>
        {EMBLEM}
      </BranchButton>
    </>
  );
}

interface ButtonProps extends BranchProps {
  readonly className: string;
  readonly style?: CSSProperties;
  /** The emblem as this place frames it; the name follows it. */
  readonly children: ReactNode;
}

function BranchButton({ spoken, dot, onOpen, className, style, children }: ButtonProps) {
  return (
    <button className={className} style={style} type="button" data-boss-branch="" data-dot={dot || undefined} aria-label={spoken} onClick={onOpen}>
      {children}
      <span className="bossBranchName">{ARENA_NAME}</span>
    </button>
  );
}
