"use client";

import type { CSSProperties } from "react";

import type { Locale } from "../../lib/i18n";
import { PYRAMID_EMBLEM_SRC } from "../../lib/pyramid/brand";
import { circleWords, type Standing } from "../../lib/pyramid/dayView";
import { pyramidTexts } from "../../lib/pyramid/texts";
import type { BranchPlace } from "../LobbyWheel";
import { branchDrawings, loweredCentre, ORBIT_STEP_DEGREES, plateBox, WHEEL_CENTRE } from "../wheelBranch";
import { PYRAMID_NAME } from "./PyramidPanel";

/** The pyramid's branch grows out of the wheel's left side, on the cup's orbit, one step above the cup. */
const DRAWINGS = branchDrawings("left");

/** The button's box for every size, as custom properties the style sheet picks from. */
const BOXES: CSSProperties = Object.assign(
  {},
  ...DRAWINGS.map((plate) => {
    const { cx, cy } = loweredCentre(plate.cx, -ORBIT_STEP_DEGREES);
    return plateBox(`pyr-${plate.size}`, cx, cy, plate.r);
  })
);

const EMBLEM = <img className="pyrBranchEmblem" src={PYRAMID_EMBLEM_SRC} alt="" width={881} height={881} draggable={false} />;

/** The Daily Pyramid's branch where the lobby draws it: a plate on the wheel, or a small one in the row under a phone's buttons. */
export function PyramidBranch({ place, standing, locale, onOpen }: {
  readonly place: BranchPlace;
  readonly standing: Standing;
  readonly locale: Locale;
  readonly onOpen: () => void;
}) {
  const words = circleWords(standing, PYRAMID_NAME, pyramidTexts(locale));
  const shared = { type: "button", "data-pyramid-branch": "", "aria-label": words.spoken, onClick: onOpen } as const;
  if (place === "compact") {
    return (
      <button {...shared} className="pyrBranch lobbyPlate">
        <span>{EMBLEM}</span>
        <span>{words.plate}</span>
      </button>
    );
  }
  return (
    <>
      <svg className="pyrBranchArt" viewBox="0 0 500 500" aria-hidden="true" style={{ "--pyr-turn": `${ORBIT_STEP_DEGREES}deg` } as CSSProperties}>
        {DRAWINGS.map((plate) => (
          <g key={plate.size} data-size={plate.size}>
            <line className="pyrShaft" x1={plate.shaftStart} y1={WHEEL_CENTRE} x2={plate.shaftEnd} y2={WHEEL_CENTRE} />
            <circle className="pyrPlate" cx={plate.cx} cy={WHEEL_CENTRE} r={plate.r} />
            <circle className="pyrPlateRing" cx={plate.cx} cy={WHEEL_CENTRE} r={plate.ringR} />
          </g>
        ))}
      </svg>
      <button {...shared} className="pyrBranch pyrBranchWheel" style={BOXES}>
        {EMBLEM}
        <span className="pyrBranchState">{words.wheel}</span>
      </button>
    </>
  );
}
