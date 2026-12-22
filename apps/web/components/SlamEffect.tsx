"use client";

import { useLayoutEffect, useRef } from "react";

import type { TableMoment } from "../lib/audio/tableMoment";
import { CATCH_UP_MS } from "../lib/audio/useTableSounds";
import { SlamPlayer, type SlamCue, type SlamPlay } from "../lib/slam/player";
import { tableEvents } from "../lib/slam/tableEvents";

/**
 * The effects of a table's tiles, drawn over it. It stands beside the table on the
 * page, finds the tiles there by itself, and needs only to know what happened.
 *
 * `moment`: what the table shows, null while it has not come yet; the same one its
 * sounds follow. `play`: the newest tile on it. `live`: the link that brings its
 * moves is up. `onCue` tells when each thing that happened is due on the screen: a
 * tile as it hits the table, then the end of its trick, the round's points and the
 * winner. A table opens its windows and sounds its sounds then, and not before.
 */
export function SlamEffect({
  moment,
  play,
  live,
  onCue
}: {
  readonly moment: TableMoment | null;
  readonly play: SlamPlay | null;
  readonly live: boolean;
  readonly onCue: (cue: SlamCue) => void;
}) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const flash = useRef<HTMLDivElement | null>(null);
  const player = useRef<SlamPlayer | null>(null);
  const seen = useRef<TableMoment | null>(null);
  const wasLive = useRef(live);
  const cue = useRef(onCue);
  cue.current = onCue;

  useLayoutEffect(() => {
    if (canvas.current === null || flash.current === null) return undefined;
    const screen = { canvas: canvas.current, pen: canvas.current.getContext("2d"), flash: flash.current };
    const slams = new SlamPlayer(canvas.current.parentElement ?? document, screen, (due) => cue.current(due));
    player.current = slams;
    const look = (): void => slams.send(document.hidden ? { type: "away" } : { type: "back", until: performance.now() + CATCH_UP_MS });
    const cut = (): void => slams.send({ type: "cut" });
    if (document.hidden) look();
    document.addEventListener("visibilitychange", look);
    window.addEventListener("resize", cut);
    return () => {
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("resize", cut);
      slams.stop();
    };
  }, []);

  // At every drawing, and before it is seen: a moment already known has nothing between it and itself.
  useLayoutEffect(() => {
    const slams = player.current;
    if (live && !wasLive.current) slams?.send({ type: "back", until: performance.now() + CATCH_UP_MS });
    wasLive.current = live;
    if (moment === null || slams === null) return;
    const events = tableEvents(seen.current, moment);
    seen.current = moment;
    for (const event of events) {
      if (event !== "play") slams.send({ type: event });
      else if (play !== null) slams.play(play);
    }
  });

  return (
    <>
      <div ref={flash} className="slamFlash" aria-hidden="true" />
      <canvas ref={canvas} className="slamCanvas" aria-hidden="true" />
    </>
  );
}
