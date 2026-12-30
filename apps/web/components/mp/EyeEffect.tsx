"use client";

import { useContext, useEffect, useLayoutEffect, useRef } from "react";

import { soundEffects } from "../../lib/audio/soundEffects";
import type { TableMoment } from "../../lib/audio/tableMoment";
import type { EyeTable } from "../../lib/eye/news";
import { askForEye } from "../../lib/eye/pictures";
import { follow, lookAt, type Seen } from "../../lib/eye/scene";
import { useMoments, useNews } from "../../lib/eye/useMoments";
import type { ShownEye } from "../../lib/eye/useShownEye";
import { TileDown } from "../../lib/slam/useLanding";

/**
 * A tile that is opened with Crystal Eye is seen and heard as it is, and the eye over it closes with a light as it is played.
 * It stands beside the table on the page and finds the tiles there by itself (`EyeTiles`). What is new it tells from two
 * drawings of the table and never from an event: a page that is loaded again shows the same tiles, and nothing moves.
 *
 * `moment`: what the table shows, the same its other effects follow. `lightning`: as the table shows it by now. `live`: the
 * link that brings its moves is up.
 */
export function EyeEffect({ eye, moment, lightning, live }: {
  readonly eye: ShownEye;
  readonly moment: TableMoment | null;
  readonly lightning: Pick<EyeTable, "revealed" | "newest">;
  readonly live: boolean;
}) {
  const root = useRef<HTMLSpanElement>(null);
  const seen = useRef<Seen | null>(null);
  const leaves = useRef<(() => void) | null>(null);
  const isDown = useContext(TileDown);
  const isNews = useNews(live);
  const plays = useMoments();
  useThings(eye.mayCome);

  // At every drawing, and before it is seen: a table that shows what it showed has nothing between it and itself.
  useLayoutEffect(() => {
    if (moment === null) return;
    const before = seen.current;
    const now = lookAt(root.current!.parentElement!, { moment, eyed: eye.eyed, ...lightning }, before);
    seen.current = now;
    if (before === null || !isNews()) return;
    const leave = follow(plays, before, now, eye.touched);
    // The page is often drawn twice for one play: the second time has nothing to add.
    if (leave === null) return;
    leaves.current = leave;
    // A tile that is slammed is not down yet as this page is seen: the slam throws it, and has it all the way.
    queueMicrotask(() => void (leaves.current = null));
  });

  useLayoutEffect(() => {
    if (!isDown) return;
    leaves.current?.();
    leaves.current = null;
  });

  return <span ref={root} hidden />;
}

/** What the Eye is seen and heard with is asked for once somebody at the table can have it. */
function useThings(mayCome: boolean): void {
  useEffect(() => {
    if (!mayCome) return;
    soundEffects.loadSound("crystalEye");
    void askForEye();
  }, [mayCome]);
}
