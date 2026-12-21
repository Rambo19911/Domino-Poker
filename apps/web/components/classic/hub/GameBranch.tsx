"use client";

import type { CSSProperties } from "react";

import { GAME_BRANDS } from "../../../lib/classic/brand";
import { otherGame, type LobbyGame } from "../../../lib/classic/lobbyGame";
import type { ClassicTexts } from "../../../lib/classic/texts";
import type { BranchPlace } from "../../LobbyWheel";
import { branchDrawings, plateBox, WHEEL_CENTRE } from "../../wheelBranch";

/** The branch that switches the game grows out of the wheel's right side. */
const DRAWINGS = branchDrawings("right");

/**
 * Beside a signed-in player's profile there is no room on the wheel's axis
 * until the window is wide: the plate climbs its orbit by this much instead,
 * and its spoke passes behind the wheel's upper arc. `classic-lobby.css` says
 * at which widths.
 */
const LIFT_DEGREES = 35;
const LIFT = (LIFT_DEGREES * Math.PI) / 180;

/** The button's box for every size, on the axis and lifted, as custom properties the style sheet picks from. */
const BOXES: CSSProperties = Object.assign(
  { "--game-lift": `${-LIFT_DEGREES}deg` },
  ...DRAWINGS.flatMap((plate) => {
    const reach = plate.cx - WHEEL_CENTRE;
    return [
      plateBox(`game-${plate.size}`, plate.cx, WHEEL_CENTRE, plate.r),
      plateBox(`game-${plate.size}-lift`, WHEEL_CENTRE + reach * Math.cos(LIFT), WHEEL_CENTRE - reach * Math.sin(LIFT), plate.r)
    ];
  })
);

interface BranchProps {
  /** The game the lobby shows now: the branch offers the other one. */
  readonly shown: LobbyGame;
  /** The points a Classic match would be played to. */
  readonly target: number;
  readonly t: ClassicTexts;
  /** Whether a signed-in player's profile stands beside the wheel. */
  readonly besideProfile: boolean;
  readonly onSwitch: () => void;
}

/** The branch that flips the lobby's coin to the other game, where the lobby draws it. */
export function GameBranch({ place, ...props }: BranchProps & { readonly place: BranchPlace }) {
  return place === "wheel" ? <GameWheelBranch {...props} /> : <SwitchButton {...props} className="gameBranch gameBranchCompact" />;
}

/** The branch on the desktop wheel: a plate on the wheel's orbit, joined to its centre by a shaft. */
function GameWheelBranch(props: BranchProps) {
  const lifts = props.besideProfile ? "" : undefined;
  return (
    <>
      <svg className="gameBranchArt" viewBox="0 0 500 500" aria-hidden="true" data-lifts={lifts} style={BOXES}>
        <defs>
          <linearGradient id="game-orbit-fade" x1="0" y1="0" x2="0" y2="1">
            <stop className="gameOrbitEnd" offset="0" />
            <stop className="gameOrbitMiddle" offset="0.5" />
            <stop className="gameOrbitEnd" offset="1" />
          </linearGradient>
        </defs>
        {DRAWINGS.map((plate) => (
          <g key={plate.size} data-size={plate.size} style={{ "--game-run": `${plate.shaftEnd - plate.shaftStart}px` } as CSSProperties}>
            <path className="gameOrbit" d={plate.orbit} />
            <line className="gameShaft" x1={plate.shaftStart} y1={WHEEL_CENTRE} x2={plate.shaftEnd} y2={WHEEL_CENTRE} />
            <circle className="gameSpark" cx={plate.shaftStart} cy={WHEEL_CENTRE} r="2.6" />
            <circle className="gamePlate" cx={plate.cx} cy={WHEEL_CENTRE} r={plate.r} />
            <circle className="gamePlateRing" cx={plate.cx} cy={WHEEL_CENTRE} r={plate.ringR} />
          </g>
        ))}
      </svg>
      <SwitchButton {...props} className="gameBranch gameBranchWheel" style={BOXES} lifts={lifts} />
    </>
  );
}

function SwitchButton({
  shown,
  target,
  t,
  onSwitch,
  className,
  style,
  lifts
}: BranchProps & { readonly className: string; readonly style?: CSSProperties; readonly lifts?: string | undefined }) {
  const offered = otherGame(shown);
  const { name, emblem } = GAME_BRANDS[offered];
  return (
    <button
      className={className}
      style={style}
      type="button"
      data-game-branch={offered}
      data-lifts={lifts}
      aria-label={t("switchTo", { game: name })}
      onClick={onSwitch}
    >
      <span className="gameBranchBg">
        <img src={emblem} alt="" draggable={false} />
      </span>
      <span className="gameBranchText" aria-hidden="true">
        <span className="gameBranchName">{name}</span>
        <span className="gameBranchTagline">{offered === "classic" ? t("taglineClassic", { target }) : t("taglinePoker")}</span>
        <span className="gameBranchAction">{t("switchGame")}</span>
      </span>
    </button>
  );
}
