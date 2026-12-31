"use client";

import { smallCrest, type CrestDesign } from "@domino-poker/shared";
import { useLayoutEffect, useRef, useState } from "react";

import { effectsAllowed } from "../../lib/effects/motion";
import { LAUREL } from "../../lib/league/leaguePictures";
import { paint } from "../../lib/teams/crestDrawing";
import { LAUREL_AROUND_CREST } from "../../lib/teams/crestUrl";
import { useDrawnCrest } from "../../lib/teams/useDrawnCrest";
import { Crest } from "./LobbyCrest";

export interface CrestPictureProps {
  readonly design: CrestDesign;
}

/** A crest drawn on the page, large. With another design the new one is set over the last. */
export const CrestPicture = ({ design }: CrestPictureProps) => (
  <span className="tmCrestArt" aria-hidden="true">
    <Whole design={design} />
  </span>
);

/** So many of the first teams of Monday wear a laurel on their crest for the week. */
const HONOURED = 3;

/**
 * The picture of a team's crest, shown `width` pixels of the page wide. `rank`: the team's place in the table on Monday; missing
 * from a server that is older than this. A crest in a laurel of its own gives that up for this one.
 */
export function HonouredCrest({ code, width, rank }: { readonly code: string; readonly width: number; readonly rank: number | null | undefined }) {
  if (rank === undefined || rank === null || rank > HONOURED) return <Crest code={code} width={width} />;
  return (
    <span className="honouredCrest">
      <img style={LAUREL_AROUND_CREST} src={LAUREL} alt="" draggable={false} />
      <Crest code={smallCrest(code)} width={width} />
    </span>
  );
}

/** The last crest stays under the new one until that is there. */
function Whole({ design }: CrestPictureProps) {
  const image = useDrawnCrest(design, { size: "large" });
  const [{ nth, now, before }, setShown] = useState<{ readonly nth: number; readonly now: ImageData | null; readonly before: ImageData | null }>({ nth: 0, now: null, before: null });
  if (image !== now) setShown({ nth: nth + 1, now: image, before: effectsAllowed() ? now : null });
  return (
    <>
      {before === null ? null : <Points key={nth - 1} image={before} state="goes" />}
      {now === null ? null : <Points key={nth} image={now} state="comes" onAnimationEnd={() => setShown((shown) => ({ ...shown, before: null }))} />}
    </>
  );
}

/** A picture of points on the page. */
export function Points({ image, state, onAnimationEnd }: { readonly image: ImageData | null; readonly state?: "comes" | "goes"; readonly onAnimationEnd?: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (image !== null) paint(canvas.current!, image);
  }, [image]);
  return <canvas ref={canvas} data-state={state} data-ready={image === null ? undefined : ""} onAnimationEnd={onAnimationEnd} />;
}
