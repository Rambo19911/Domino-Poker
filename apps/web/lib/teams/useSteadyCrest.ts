"use client";

import { useEffect, useState } from "react";

import { loadPicture } from "../slam/picture";
import { crestAddress } from "./crest";

/**
 * The code of the crest to be shown: of another crest once its pictures are here, and until then of the last one, so that no
 * empty place is seen between the two. `null`: none. `place`: where it stands; what comes first in a place is shown at once.
 * `widths`: how wide it is shown there; must stay the same array.
 */
export function useSteadyCrest(place: string | null, code: string | null, widths: readonly number[]): string | null {
  const [shown, setShown] = useState({ place, code });
  const isAtOnce = shown.place !== place || code === null;
  if (isAtOnce && (shown.place !== place || shown.code !== code)) setShown({ place, code });
  const isAwaited = !isAtOnce && shown.code !== code;
  useEffect(() => {
    if (!isAwaited) return undefined;
    let isOver = false;
    // One that does not come is shown all the same: the place itself knows what stands there instead.
    void Promise.allSettled(widths.map((width) => loadPicture(crestAddress(code!, width)))).then(() => {
      if (!isOver) setShown({ place, code });
    });
    return () => {
      isOver = true;
    };
  }, [isAwaited, place, code, widths]);
  return isAtOnce ? code : shown.code;
}
