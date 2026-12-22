// @vitest-environment happy-dom
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SlamEffect } from "../../components/SlamEffect";
import type { TableMoment } from "../../lib/audio/tableMoment";
import type { SlamCue, SlamPlay } from "../../lib/slam/player";
import { holdClock, moved, styles, stubPen, stubPlaces, tableHtml, wantMotion } from "./table";

const mid: TableMoment = { round: 2, tiles: 5, tricks: 1, over: null, countdown: null, fromStart: false };
const next: TableMoment = { ...mid, tiles: 6 };
const play: SlamPlay = { effect: "slam.emerald-wave", moment: { power: 1, shake: "full", reach: "table" }, nth: 1, from: null };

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
});
