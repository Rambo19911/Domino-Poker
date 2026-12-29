"use client";

import { crestCode, crestFiles, FIGURE_AT, LAUREL_AT, parseCrest, type CrestDesign } from "@domino-poker/shared";
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";

import { effectsAllowed } from "../../lib/effects/motion";
import { loadPicture } from "../../lib/slam/picture";
import { drawnCrest, paint, partAddress } from "../../lib/teams/crestDrawing";
import { useDrawnCrest } from "../../lib/teams/useDrawnCrest";

export interface CrestPictureProps {
  readonly design: CrestDesign;
  /**
   * It is not whole yet: it comes together out of its parts, and a light goes over it. Taken back it is whole at once, as
   * it is without motion.
   */
  readonly isComing?: boolean;
  /** It is whole, and nothing of it moves any more. Must stay the same function. */
  readonly onWhole?: () => void;
}

/** A crest drawn on the page, large. With another design the new one is set over the last. */
export function CrestPicture({ design, isComing = false, onWhole = nothing }: CrestPictureProps) {
  const moves = isComing && effectsAllowed();
  useEffect(() => {
    if (isComing && !moves) onWhole();
  }, [isComing, moves, onWhole]);
  return (
    <span className="tmCrestArt" data-coming={moves || undefined} aria-hidden="true">
      <Whole design={design} />
      {moves ? <Pieces code={crestCode(design)} onWhole={onWhole} /> : null}
    </span>
  );
}

const nothing = (): void => undefined;

/** The last crest stays under the new one until that is there. */
function Whole({ design }: Pick<CrestPictureProps, "design">) {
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
export function Points({ image, state, step, onAnimationEnd }: { readonly image: ImageData | null; readonly state?: "comes" | "goes"; readonly step?: number; readonly onAnimationEnd?: () => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    if (image !== null) paint(canvas.current!, image);
  }, [image]);
  return <canvas ref={canvas} data-state={state} data-step={step} data-ready={image === null ? undefined : ""} onAnimationEnd={onAnimationEnd} />;
}

/** Where a part stands in the crest, and the crest in its laurel. */
const boxOf = ({ x, y, side }: typeof LAUREL_AT): CSSProperties => ({ left: `${(x - side / 2) * 100}%`, top: `${(y - side / 2) * 100}%`, width: `${side * 100}%`, height: `${side * 100}%` });

/** The four steps: the field, its pattern, the frame with its laurel, and the figure. They begin when all of them are there. */
function Pieces({ code, onWhole }: { readonly code: string; readonly onWhole: () => void }) {
  const [fields, setFields] = useState<readonly [plain: ImageData, patterned: ImageData] | null>(null);
  const design = parseCrest(code)!;
  const { shield, figure, frame, laurel } = crestFiles(design, true);
  useEffect(() => {
    let isOver = false;
    piecesOf(code, () => isOver).then(
      (come) => {
        if (!isOver && come !== null) setFields(come);
      },
      () => {
        if (!isOver) onWhole();
      }
    );
    return () => {
      isOver = true;
    };
  }, [code, onWhole]);
  if (fields === null) return null;
  return (
    <span className="tmCrestPieces">
      {laurel === null ? null : <img data-step={3} src={partAddress(laurel)} alt="" />}
      <span className="tmCrestInner" style={laurel === null ? undefined : boxOf(LAUREL_AT)}>
        <Points image={fields[0]} step={1} />
        <Points image={fields[1]} step={2} />
        <img data-step={3} src={partAddress(frame)} alt="" />
        <img data-step={4} src={partAddress(figure)} alt="" style={boxOf(FIGURE_AT[design.shield])} />
      </span>
      <span className="tmCrestLight" style={outlineOf([shield.light, frame], laurel)}>
        <i onAnimationEnd={onWhole} />
      </span>
    </span>
  );
}

/** All that comes together, ready to be drawn. `null`: nobody waits for it any more. */
async function piecesOf(code: string, isOver: () => boolean): Promise<readonly [ImageData, ImageData] | null> {
  const design = parseCrest(code)!;
  const { figure, frame, laurel } = crestFiles(design, true);
  const field = (pattern: CrestDesign["pattern"]) => drawnCrest({ ...design, pattern }, { size: "large", without: "figure and frame" }, isOver);
  const [plain, patterned] = await Promise.all([field("plain"), field(design.pattern), ...[figure, frame, laurel].map((file) => file && loadPicture(partAddress(file)))] as const);
  return plain === null || patterned === null ? null : [plain, patterned];
}

/** The light is seen on the crest alone: on what its parts cover. */
function outlineOf(parts: readonly string[], laurel: string | null): CSSProperties {
  const { x, y, side } = LAUREL_AT;
  /** As the style sheet counts: how much of the room beside the picture lies before it. */
  const before = (middle: number): string => `${((middle - side / 2) / (1 - side)) * 100}%`;
  const [size, place] = laurel === null ? ["100%", "0 0"] : [`${side * 100}%`, `${before(x)} ${before(y)}`];
  const layers = [...parts.map((file) => ({ file, size, place })), ...(laurel === null ? [] : [{ file: laurel, size: "100%", place: "0 0" }])];
  const [maskImage, maskSize, maskPosition] = [layers.map(({ file }) => `url("${partAddress(file)}")`).join(), layers.map((one) => one.size).join(), layers.map((one) => one.place).join()];
  return { maskImage, maskSize, maskPosition, WebkitMaskImage: maskImage, WebkitMaskSize: maskSize, WebkitMaskPosition: maskPosition };
}
