import { describe, expect, it } from "vitest";

import { WritingPace } from "../../src/chat/WritingPace.js";

describe("the pace of a chat", () => {
  const start = (pace?: ConstructorParameters<typeof WritingPace>[1]) => {
    let now = 1_000;
    const writing = new WritingPace(() => now, pace);
    /** How many of so many messages at once may go. */
    const passed = (messages: number, writer = "ann"): number => Array.from({ length: messages }, () => writing.check(writer)).filter(Boolean).length;
    return { writing, passed, pass: (ms: number) => (now += ms) };
  };

  it("is five at once and then one in two seconds, for each writer apart", () => {
    const { passed, pass } = start();
    expect([passed(7), passed(7, "ben")]).toEqual([5, 5]);
    pass(1_999);
    expect(passed(1)).toBe(0);
    pass(1);
    expect(passed(2)).toBe(1);
    pass(60_000);
    expect(passed(7)).toBe(5);
  });

  it("can be another, and is never none at all", () => {
    expect(start({ burst: 2 }).passed(9)).toBe(2);
    const { passed, pass } = start({ burst: 0, refillMs: 0 });
    expect(passed(9)).toBe(1);
    pass(1);
    expect(passed(9)).toBe(1);
  });

  it("begins anew for who is forgotten; with many writers only those are who have rested", () => {
    const { writing, passed, pass } = start();
    passed(5);
    writing.forget("ann");
    expect(passed(5)).toBe(5);
    pass(9_999);
    for (let n = 0; n < 10_000; n += 1) writing.check(`writer ${n}`);
    // Ann has not rested for the whole ten seconds: four are back, and the fifth is not.
    expect(passed(9)).toBe(4);
    pass(10_000);
    expect(passed(9)).toBe(5);
    expect(Reflect.get(writing, "buckets")).toHaveProperty("size", 1);
  });
});
