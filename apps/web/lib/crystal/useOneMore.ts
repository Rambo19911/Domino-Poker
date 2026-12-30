"use client";

import { useContext, useEffectEvent, useLayoutEffect, useRef } from "react";

import { TileDown } from "../slam/useLanding";

/** Does it each time there are more than before, as a trick won or a round over: once the tile that brought it has hit the table. `count` is undefined where there are none to count. */
export function useOneMore(count: number | undefined, act: () => void): void {
  const seen = useRef(count);
  const isDown = useContext(TileDown);
  const actNow = useEffectEvent(act);
  useLayoutEffect(() => {
    if (!isDown) return;
    const isMore = (count ?? 0) > (seen.current ?? 0);
    seen.current = count;
    if (isMore) actNow();
  }, [count, isDown]);
}
