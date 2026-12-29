"use client";

import { crestCode, parseCrest, type CrestDesign } from "@domino-poker/shared";
import { useEffect, useState } from "react";

import { drawnCrest, type HowToDraw } from "./crestDrawing";

/** The crest as a picture; until another one is drawn, the last one. `null`: there is none yet, or its parts do not come. */
export function useDrawnCrest(design: CrestDesign, { size, without }: HowToDraw): ImageData | null {
  const [image, setImage] = useState<ImageData | null>(null);
  const code = crestCode(design);
  useEffect(() => {
    let isOver = false;
    drawnCrest(parseCrest(code)!, { size, without }, () => isOver).then(
      (drawn) => {
        if (drawn !== null && !isOver) setImage(drawn);
      },
      () => undefined
    );
    return () => {
      isOver = true;
    };
  }, [code, size, without]);
  return image;
}
