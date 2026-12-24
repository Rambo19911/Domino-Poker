"use client";

import type { CSSProperties } from "react";

import { GAME_BRANDS } from "../../../lib/classic/brand";
import { nextGame, type LobbyGame } from "../../../lib/classic/lobbyGame";
import type { ClassicTexts } from "../../../lib/classic/texts";
import type { BranchPlace } from "../../LobbyWheel";
import { branchDrawings, loweredCentre, ORBIT_STEP_DEGREES, plateBox, WHEEL_CENTRE } from "../../wheelBranch";

/** The branches that switch the game grow out of the wheel's right side. */
const DRAWINGS = branchDrawings("right");

/**
 * The plate's box for every size, on the axis and moved along its orbit by
 * `degrees` (down, or up when negative), as custom properties the style sheet
 * picks from: `classic-lobby.css` says at which widths a plate leaves the axis.
 */
const boxesAt = (degrees: number): CSSProperties =>
  Object.assign(
    { "--game-lift": `${degrees}deg` },
    ...DRAWINGS.flatMap((plate) => {
      const moved = loweredCentre(plate.cx, degrees);
      return [
        plateBox(`game-${plate.size}`, plate.cx, WHEEL_CENTRE, plate.r),
        plateBox(`game-${plate.size}-lift`, moved.cx, moved.cy, plate.r)
      ];
    })
  );

const UPPER = boxesAt(-ORBIT_STEP_DEGREES);
const LOWER = boxesAt(ORBIT_STEP_DEGREES);

interface BranchProps {
  /** The game the lobby shows now: the branches offer the others. */
  readonly shown: LobbyGame;
  readonly t: ClassicTexts;
  /** Whether a signed-in player's profile stands beside the wheel. */
  readonly besideProfile: boolean;
  /** Flips the coin to this game; to the next one when none is named. */
  readonly onSwitch: (to?: LobbyGame) => void;
}

/** The branch that flips the lobby's coin to the next game, where the lobby draws it; on a wide window a second one leads to the game after it. */
export function GameBranch({ place, ...props }: BranchProps & { readonly place: BranchPlace }) {
  if (place === "wheel") return <GameWheelBranches {...props} />;
  const { shown, t, onSwitch } = props;
  return <SwitchButton offered={nextGame(shown)} t={t} onSwitch={() => onSwitch()} className="gameBranch gameBranchCompact" />;
}

/**
 * The plates on the desktop wheel. One other game stands on the wheel's axis;
 * beside the profile there is no room for it until the window is wide, so it
 * climbs its orbit. Two stand a step above and a step under the axis.
 */
function GameWheelBranches({ shown, t, besideProfile, onSwitch }: BranchProps) {
  const next = nextGame(shown);
  const other = nextGame(next);
  const upper = { offered: next, t, onSwitch: () => onSwitch(), style: UPPER };
  if (other === shown) return <WheelPlate {...upper} lifts={besideProfile ? "" : undefined} />;
  return (
    <>
      <WheelPlate {...upper} lifts="always" />
      <WheelPlate offered={other} t={t} onSwitch={() => onSwitch(other)} style={LOWER} lifts="always" second />
    </>
  );
}

interface PlateProps {
  /** The game this plate leads to. */
  readonly offered: LobbyGame;
  readonly t: ClassicTexts;
  readonly onSwitch: () => void;
  readonly style?: CSSProperties;
  /** Whether the plate leaves the wheel's axis: always, or (empty) while the window is not wide. */
  readonly lifts?: "" | "always" | undefined;
  /** The lower plate, which a narrower window has no room for. */
  readonly second?: boolean;
}

/** A plate on the wheel's orbit, joined to its centre by a shaft. The orbit they share is drawn with the first. */
function WheelPlate(props: PlateProps) {
  const { style, lifts, second } = props;
  return (
    <>
      <svg className="gameBranchArt" viewBox="0 0 500 500" aria-hidden="true" data-lifts={lifts} data-second={second} style={style}>
        {second ? null : (
          <defs>
            <linearGradient id="game-orbit-fade" x1="0" y1="0" x2="0" y2="1">
              <stop className="gameOrbitEnd" offset="0" />
              <stop className="gameOrbitMiddle" offset="0.5" />
              <stop className="gameOrbitEnd" offset="1" />
            </linearGradient>
          </defs>
        )}
        {DRAWINGS.map((plate) => (
          <g key={plate.size} data-size={plate.size} style={{ "--game-run": `${plate.shaftEnd - plate.shaftStart}px` } as CSSProperties}>
            {second ? null : <path className="gameOrbit" d={plate.orbit} />}
            <line className="gameShaft" x1={plate.shaftStart} y1={WHEEL_CENTRE} x2={plate.shaftEnd} y2={WHEEL_CENTRE} />
            <circle className="gameSpark" cx={plate.shaftStart} cy={WHEEL_CENTRE} r="2.6" />
            <circle className="gamePlate" cx={plate.cx} cy={WHEEL_CENTRE} r={plate.r} />
            <circle className="gamePlateRing" cx={plate.cx} cy={WHEEL_CENTRE} r={plate.ringR} />
          </g>
        ))}
      </svg>
      <SwitchButton {...props} className="gameBranch gameBranchWheel" />
    </>
  );
}

function SwitchButton({ offered, t, onSwitch, className, style, lifts, second }: PlateProps & { readonly className: string }) {
  const { name, emblem } = GAME_BRANDS[offered];
  return (
    <button
      className={className}
      style={style}
      type="button"
      data-game-branch={second ? undefined : offered}
      data-second={second}
      data-lifts={lifts}
      aria-label={t("switchTo", { game: name })}
      onClick={onSwitch}
    >
      <span className="gameBranchBg">
        <img src={emblem} alt="" draggable={false} />
      </span>
      <span className="gameBranchText" aria-hidden="true">
        <span className="gameBranchName">{name}</span>
        <span className="gameBranchAction">{t("switchGame")}</span>
      </span>
    </button>
  );
}
