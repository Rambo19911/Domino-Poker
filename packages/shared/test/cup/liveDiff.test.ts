import { describe, expect, it } from "vitest";

import { applyOps, diff, type LiveValue } from "../../src/cup/liveDiff.js";

/** A small seeded generator, so a failure names the case that made it. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function value(next: () => number, depth: number): LiveValue {
  const pick = Math.floor(next() * (depth > 2 ? 4 : 6));
  switch (pick) {
    case 0:
      return null;
    case 1:
      return Math.floor(next() * 5);
    case 2:
      return next() < 0.5;
    case 3:
      return ["a", "b", "c"][Math.floor(next() * 3)]!;
    case 4:
      return Array.from({ length: Math.floor(next() * 4) }, () => value(next, depth + 1));
    default: {
      const keys = ["x", "y", "z"].filter(() => next() < 0.6);
      return Object.fromEntries(keys.map((key) => [key, value(next, depth + 1)]));
    }
  }
}

/** A value close to `base`: some leaves changed, some kept, so the diff has both to tell apart. */
function nudge(base: LiveValue, next: () => number): LiveValue {
  if (next() < 0.2) {
    return value(next, 2);
  }
  if (Array.isArray(base)) {
    return base.map((item) => nudge(item, next));
  }
  if (base !== null && typeof base === "object") {
    return Object.fromEntries(Object.entries(base).map(([key, item]) => [key, nudge(item, next)]));
  }
  return base;
}

describe("diff and applyOps", () => {
  it("bring any value to any other: what the client applies is what the server has", () => {
    for (let seed = 1; seed <= 2_000; seed += 1) {
      const next = random(seed);
      const before = value(next, 0);
      const after = next() < 0.5 ? nudge(before, next) : value(next, 0);
      const ops = diff(before, after);
      expect(applyOps(structuredClone(before), ops), `seed ${seed}`).toEqual(after);
    }
  });

  it("send nothing for a value that did not change", () => {
    const table = { no: 3, s: [{ p: 0, pts: 12 }, { p: null, pts: 4 }] };
    expect(diff(table, structuredClone(table))).toEqual([]);
  });

  it("send only the leaf that changed, at its path", () => {
    const before = { tables: [{ no: 1, pts: [0, 0] }, { no: 2, pts: [5, 3] }] };
    const after = { tables: [{ no: 1, pts: [0, 0] }, { no: 2, pts: [5, 9] }] };
    expect(diff(before, after)).toEqual([{ p: ["tables", 1, "pts", 1], v: 9 }]);
  });

  it("send a list or object whole where that is shorter than its changes one by one", () => {
    const before = { tables: [{ no: 1, st: "play", s: [{ p: 0, pts: 0 }, { p: 1, pts: 0 }] }] };
    const after = { tables: [{ no: 1, st: "done", s: [{ p: 0, pts: 50 }, { p: 1, pts: 40 }] }] };
    expect(diff(before, after)).toEqual([{ p: ["tables", 0], v: after.tables[0] }]);
    // One leaf of a large object stays one op.
    const wide = { a: "x".repeat(50), b: 1 };
    expect(diff(wide, { ...wide, b: 2 })).toEqual([{ p: ["b"], v: 2 }]);
  });

  it("replace a list whose length changed, and an object whose keys changed, whole", () => {
    expect(diff({ rows: [1, 2] }, { rows: [1, 2, 3] })).toEqual([{ p: ["rows"], v: [1, 2, 3] }]);
    expect(diff({ seat: { p: 0, ap: true } }, { seat: { p: 0 } })).toEqual([{ p: ["seat"], v: { p: 0 } }]);
  });

  it("replace the whole value at the empty path when its kind changed", () => {
    expect(diff(null, { a: 1 })).toEqual([{ p: [], v: { a: 1 } }]);
    expect(applyOps(null, [{ p: [], v: { a: 1 } }])).toEqual({ a: 1 });
  });

  it("refuses an op whose path the value does not have", () => {
    expect(() => applyOps(3, [{ p: ["a"], v: 1 }])).toThrow();
    expect(() => applyOps([1], [{ p: ["a"], v: 1 }])).toThrow();
    expect(() => applyOps({ a: 1 }, [{ p: [0], v: 1 }])).toThrow();
  });

  it("does not change the value it is given", () => {
    const before = { a: [1, 2] };
    applyOps(before, [{ p: ["a", 0], v: 7 }]);
    expect(before).toEqual({ a: [1, 2] });
  });
});
