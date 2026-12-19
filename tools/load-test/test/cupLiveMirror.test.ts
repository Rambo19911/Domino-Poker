import { describe, expect, it } from "vitest";

import { CupLiveMirror } from "../src/cupLiveMirror.js";

const snapshot = (topic: string, v: number, data: unknown) => ({ type: "CUP_SNAPSHOT", topic, v, now: 1, data });
const delta = (topic: string, from: number, v: number, ops: unknown[]) => ({ type: "CUP_DELTA", topic, from, v, ops });

describe("CupLiveMirror: a client's copy of the live topics", () => {
  it("holds a topic from its snapshot and applies each delta from the version it holds", () => {
    const mirror = new CupLiveMirror();
    mirror.take(snapshot("stage:0", 10, { tables: [{ pts: 0 }] }));
    mirror.take(delta("stage:0", 10, 11, [{ p: ["tables", 0, "pts"], v: 5 }]));
    expect(mirror.held("stage:0")).toEqual({ v: 11, data: { tables: [{ pts: 5 }] } });
    expect(mirror.gaps).toBe(0);
  });

  it("counts a delta from a version it does not hold as a gap, and keeps what it held", () => {
    const mirror = new CupLiveMirror();
    mirror.take(delta("race", 3, 4, [{ p: [], v: 1 }]));
    mirror.take(snapshot("race", 10, null));
    mirror.take(delta("race", 11, 12, [{ p: [], v: 1 }]));
    expect(mirror.gaps).toBe(2);
    expect(mirror.held("race")).toEqual({ v: 10, data: null });
  });

  it("knows the stage being played from the summary, and the versions to ask with", () => {
    const mirror = new CupLiveMirror();
    expect(mirror.currentStage()).toBeUndefined();
    mirror.take(snapshot("summary", 5, { played: { current: 0 } }));
    mirror.take(snapshot("race", 6, null));
    expect(mirror.currentStage()).toBe(0);
    mirror.take(delta("summary", 5, 7, [{ p: ["played", "current"], v: 1 }]));
    expect(mirror.currentStage()).toBe(1);
    expect(mirror.have(["summary", "race", "stage:1"])).toEqual({ summary: 7, race: 6 });
  });

  it("ignores frames that are not topics", () => {
    const mirror = new CupLiveMirror();
    expect(mirror.take({ type: "WELCOME" })).toBe(false);
    expect(mirror.take(snapshot("me", 1, {}))).toBe(true);
  });
});
