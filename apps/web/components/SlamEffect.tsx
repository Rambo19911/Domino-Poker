"use client";

import { Component, useLayoutEffect, useRef, type RefObject } from "react";

import type { TableMoment } from "../lib/audio/tableMoment";
import { CATCH_UP_MS } from "../lib/audio/useTableSounds";
import { isThrown, SlamPlayer, type SlamCue, type TablePlay } from "../lib/slam/player";
import { tableEvents } from "../lib/slam/tableEvents";
import { stagePlaces, tableTiles, type Place } from "../lib/slam/tableTiles";
import { screenShake, tableEffects } from "../lib/tableEffects";

/**
 * The effects of a table's tiles, drawn over it. It stands beside the table on the
 * page, finds the tiles there by itself, and needs only to know what happened.
 *
 * `moment`: what the table shows, null while it has not come yet; the same one its
 * sounds follow. `play`: the newest tile on it. `live`: the link that brings its
 * moves is up. `roundWindow`: a round's points come in a window over the table. `onCue` tells when each thing that happened is due on the screen: a
 * tile as it hits the table, then the end of its trick, the round's points and the
 * winner. A table opens its windows and sounds its sounds then, and not before.
 */
export function SlamEffect({
  moment,
  play,
  live,
  roundWindow = false,
  onCue
}: {
  readonly moment: TableMoment | null;
  readonly play: TablePlay | null;
  readonly live: boolean;
  readonly roundWindow?: boolean;
  readonly onCue: (cue: SlamCue) => void;
}) {
  const canvas = useRef<HTMLCanvasElement | null>(null);
  const flash = useRef<HTMLDivElement | null>(null);
  const player = useSlamPlayer(canvas, flash, onCue);
  const seen = useRef<TableMoment | null>(null);
  const wasLive = useRef(live);
  /** The tiles that were in the hands before the page last changed, and where each lay. */
  const hands = useRef<ReadonlyMap<HTMLElement, Place>>(new Map());

  // At every drawing, and before it is seen: a moment already known has nothing between it and itself.
  useLayoutEffect(() => {
    const slams = player.current;
    if (live && !wasLive.current) slams?.send({ type: "back", until: performance.now() + CATCH_UP_MS });
    wasLive.current = live;
    slams?.follow();
    if (moment === null || slams === null) return;
    const events = tableEvents(seen.current, moment);
    seen.current = moment;
    for (const event of events) {
      if (event === "roundEnd") slams.send({ type: event, noWindow: !roundWindow });
      else if (event !== "play") slams.send({ type: event });
      else if (play !== null) slams.play({ ...play, from: leftFrom(hands.current) });
    }
  });

  const beforeChange = (): void => {
    const thrown = moment !== null && play !== null && isThrown(play) && tableEvents(seen.current, moment).includes("play");
    hands.current = thrown ? handsOf(canvas.current?.parentElement ?? document) : new Map();
  };

  return (
    <>
      <BeforeChange look={beforeChange} />
      <div ref={flash} className="slamFlash" aria-hidden="true" />
      <canvas ref={canvas} className="slamCanvas" aria-hidden="true" />
    </>
  );
}

/** Plays the table's effects while it is on the screen, and leaves no trace of them after it. */
function useSlamPlayer(canvas: RefObject<HTMLCanvasElement | null>, flash: RefObject<HTMLDivElement | null>, onCue: (cue: SlamCue) => void): RefObject<SlamPlayer | null> {
  const player = useRef<SlamPlayer | null>(null);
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
    const switches = [tableEffects.subscribe(cut), screenShake.subscribe(cut)];
    return () => {
      for (const leave of switches) leave();
      document.removeEventListener("visibilitychange", look);
      window.removeEventListener("resize", cut);
      slams.stop();
    };
  }, [canvas, flash]);

  return player;
}

function handsOf(root: ParentNode): ReadonlyMap<HTMLElement, Place> {
  const table = tableTiles(root);
  if (table === null) return new Map();
  const { placeOf } = stagePlaces(table.stage);
  return new Map([...table.hand, ...table.others].map((tile) => [tile, placeOf(tile)]));
}

/** Where the tile lay that is in no hand any more; null where nobody saw it there. */
function leftFrom(hands: ReadonlyMap<HTMLElement, Place>): Place | null {
  return [...hands].find(([tile]) => !tile.isConnected)?.[1] ?? null;
}

/** Looks at the page just before it changes: the tile that is played still lies in its hand. Only a class can. */
class BeforeChange extends Component<{ readonly look: () => void }> {
  override getSnapshotBeforeUpdate(): null {
    this.props.look();
    return null;
  }

  /** React asks for it beside the one above. */
  override componentDidUpdate(): void {}

  override render(): null {
    return null;
  }
}
