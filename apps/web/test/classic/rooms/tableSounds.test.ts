import { describe, expect, it } from "vitest";

import { soundMarks, soundsBetween, type SoundMarks } from "../../../lib/classic/rooms/tableSounds";
import type { TableScene } from "../../../lib/classic/scene";

const quiet: SoundMarks = { tiles: 0, over: false, countdown: null };

describe("the table's sounds", () => {
  it("sounds a tile put down, and not a line that only stays or starts again", () => {
    expect(soundsBetween({ ...quiet, tiles: 3 }, { ...quiet, tiles: 4 })).toEqual(["tilePlaced"]);
    expect(soundsBetween({ ...quiet, tiles: 4 }, { ...quiet, tiles: 4 })).toEqual([]);
    expect(soundsBetween({ ...quiet, tiles: 9 }, { ...quiet, tiles: 0 })).toEqual([]);
  });

  it("sounds a round's end once, when its verdict comes", () => {
    expect(soundsBetween(quiet, { ...quiet, over: true })).toEqual(["roundWin"]);
    expect(soundsBetween({ ...quiet, over: true }, { ...quiet, over: true })).toEqual([]);
  });

  it("ticks each of the last three seconds before a start, once each, and not at zero", () => {
    expect(soundsBetween({ ...quiet, countdown: 4 }, { ...quiet, countdown: 3 })).toEqual(["bidClick"]);
    expect(soundsBetween({ ...quiet, countdown: 2 }, { ...quiet, countdown: 1 })).toEqual(["bidClick"]);
    expect(soundsBetween({ ...quiet, countdown: 3 }, { ...quiet, countdown: 3 })).toEqual([]);
    expect(soundsBetween({ ...quiet, countdown: 5 }, { ...quiet, countdown: 4 })).toEqual([]);
    expect(soundsBetween({ ...quiet, countdown: 1 }, { ...quiet, countdown: 0 })).toEqual([]);
    expect(soundsBetween({ ...quiet, countdown: 1 }, quiet)).toEqual([]);
  });

  it("reads the marks from the table: none before a match", () => {
    expect(soundMarks(null, 7)).toEqual({ tiles: 0, over: false, countdown: 7 });
    const scene = { view: { line: [[1, 2], [2, 3]] }, verdict: { kind: "out" } } as unknown as TableScene;
    expect(soundMarks(scene, null)).toEqual({ tiles: 2, over: true, countdown: null });
    expect(soundMarks({ ...scene, verdict: null }, null)).toEqual({ tiles: 2, over: false, countdown: null });
  });
});
