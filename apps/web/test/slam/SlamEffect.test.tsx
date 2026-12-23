// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SlamEffect } from "../../components/SlamEffect";
import type { TableMoment } from "../../lib/audio/tableMoment";
import { SlamPlayer, type SlamCue, type TablePlay } from "../../lib/slam/player";
import { tableEffects } from "../../lib/tableEffects";
import { holdClock, moved, styles, stubPen, stubPlaces, tableHtml, wantMotion } from "./table";

const mid: TableMoment = { round: 2, tiles: 5, tricks: 1, over: null, countdown: null, fromStart: false };
const next: TableMoment = { ...mid, tiles: 6 };
const play: TablePlay = { effect: "slam.emerald-wave", moment: { power: 1, shake: "full", reach: "table" }, nth: 1 };

const TABLE = { __html: tableHtml() };

let cues: string[];
/** The table beside the effect, as `MpPlayStage` puts them. */
function open(moment: TableMoment | null, live = true) {
  const at = (shown: TableMoment | null, up: boolean) => (
    <main id="room">
      <div dangerouslySetInnerHTML={TABLE} />
      <SlamEffect moment={shown} play={play} live={up} onCue={({ cue, heard }: SlamCue) => cues.push(heard ? cue : `${cue} (silent)`)} />
    </main>
  );
  const view = render(at(moment, live));
  return { show: (shown: TableMoment, up = true) => view.rerender(at(shown, up)), close: () => view.unmount() };
}
function look(hidden: boolean): void {
  vi.spyOn(document, "hidden", "get").mockReturnValue(hidden);
  document.dispatchEvent(new Event("visibilitychange"));
}

beforeEach(() => {
  cues = [];
  holdClock();
  wantMotion(true);
  stubPlaces();
  stubPen();
});

afterEach(() => {
  cleanup();
  tableEffects.set(true);
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("the effects of a table on the page", () => {
  it("are one for each tile played, and none for another drawing of the same", () => {
    const { show } = open(mid);
    show(next);
    vi.advanceTimersByTime(300);
    expect(moved("trick 1")).toBeGreaterThan(0);
    show({ ...next });
    vi.advanceTimersByTime(4000);
    show({ ...next });
    expect(cues).toEqual(["landed"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("are none for a page loaded again and for who joins midway", () => {
    const { show } = open(null);
    show(next);
    expect([cues, vi.getTimerCount()]).toEqual([[], 0]);
  });

  it("hold the trick's end and the round's points until the tile strikes", () => {
    const { show } = open({ ...mid, tiles: 27, tricks: 6 });
    show({ ...mid, tiles: 28, tricks: 7, over: "round" });
    expect(cues).toEqual([]);
    vi.advanceTimersByTime(495);
    expect(cues).toEqual(["landed", "trickEnd", "roundEnd"]);
  });

  it("end with the tab that is hidden, and what was missed there is not played again", () => {
    const { show } = open(mid);
    show(next);
    vi.advanceTimersByTime(100);
    look(true);
    expect(moved("trick 1")).toBe(0);
    expect(cues).toEqual(["landed (silent)"]);
    show({ ...mid, tiles: 7 });
    look(false);
    vi.advanceTimersByTime(500);
    show({ ...mid, tiles: 8, tricks: 2 });
    expect(cues.slice(1)).toEqual(["landed (silent)", "landed (silent)", "trickEnd (silent)"]);
    vi.advanceTimersByTime(600);
    show({ ...mid, tiles: 9, tricks: 2 });
    vi.advanceTimersByTime(600);
    expect(cues.at(-1)).toBe("landed");
  });

  it("do not play again what comes in when the link is back", () => {
    const { show } = open(mid, false);
    show(next, true);
    expect(cues).toEqual(["landed (silent)"]);
  });

  it("leave the table as it was when they are closed midway, and when its size changes", () => {
    const { show, close } = open(mid);
    const before = styles();
    show(next);
    vi.advanceTimersByTime(600);
    window.dispatchEvent(new Event("resize"));
    expect(styles()).toEqual(before);
    expect(vi.getTimerCount()).toBe(0);
    show({ ...mid, tiles: 7 });
    vi.advanceTimersByTime(100);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    close();
    expect(vi.getTimerCount()).toBe(0);
  });

  it("burn out when the table is drawn without the slammed tile", () => {
    const { show } = open(mid);
    show(next);
    vi.advanceTimersByTime(600);
    expect(vi.getTimerCount()).toBeGreaterThan(0);
    document.querySelector(".playedTileWithLabel")!.remove();
    show({ ...next });
    expect([cues, vi.getTimerCount() > 0]).toEqual([["landed"], true]);
    vi.advanceTimersByTime(750);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("listen to nothing any more once the table is closed", () => {
    const send = vi.spyOn(SlamPlayer.prototype, "send");
    open(mid).close();
    send.mockClear();
    tableEffects.set(false);
    window.dispatchEvent(new Event("resize"));
    document.dispatchEvent(new Event("visibilitychange"));
    expect(send).not.toHaveBeenCalled();
  });

  it("end at once when the player turns them off in the middle of one", () => {
    const { show } = open(mid);
    const before = styles();
    show(next);
    vi.advanceTimersByTime(300);
    tableEffects.set(false);
    expect(styles()).toEqual(before);
    expect(cues).toEqual(["landed"]);
    show({ ...mid, tiles: 7 });
    expect([cues, vi.getTimerCount()]).toEqual([["landed", "landed"], 0]);
  });
});

describe("where a slammed tile comes from", () => {
  /** A hand from which `play` takes one tile, as a table draws it. */
  function hand(tiles: readonly string[], others: number) {
    const at = (x: number, y: number) => ({ "data-at": `${x},${y}` });
    return (moment: TableMoment, played: boolean) => (
      <main id="room">
        <div className="fixedStage" {...at(960, 540)}>
          {played ? <div className="playedTileWithLabel"><span className="dominoTile" data-tile="played" {...at(600, 500)} /></div> : null}
          {tiles.map((tile, nth) => (
            <button key={`${tile}-${nth}`} className="humanTileButton"><span className="dominoTile" {...at(500 + nth * 90, 900)} /></button>
          ))}
          {Array.from({ length: others }, (_, nth) => <span key={nth} className="hiddenTile" {...at(1700, 300 + nth * 88)} />)}
        </div>
        <SlamEffect moment={moment} play={play} live onCue={() => undefined} />
      </main>
    );
  }

  it("is its place in the player's own hand", () => {
    const view = render(hand(["a", "b", "c"], 3)(mid, false));
    view.rerender(hand(["a", "c"], 3)(next, true));
    // The second tile lay at 590, 900.
    expect(moved("played")).toBeCloseTo(Math.hypot(10, 400), 0);
  });

  it("is the hand of another player, where that is on the table", () => {
    const view = render(hand(["a", "b"], 3)(mid, false));
    view.rerender(hand(["a", "b"], 2)(next, true));
    expect(moved("played")).toBeCloseTo(Math.hypot(1100, 24), 0);
  });

  it("is its own place in the trick, where nobody saw it before", () => {
    const view = render(hand(["a", "b"], 0)(mid, false));
    view.rerender(hand(["a", "b"], 0)(next, true));
    expect(moved("played")).toBe(0);
  });
});
