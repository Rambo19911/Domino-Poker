import { describe, expect, it } from "vitest";
import { moveText, parseMove } from "../../src/pyramid";

describe("a move as text", () => {
  it.each([
    ["t0", { kind: "alone", at: 0 }],
    ["t27", { kind: "alone", at: 27 }],
    ["p22", { kind: "park", at: 22 }],
    ["m21+5", { kind: "pair", at: 21, with: 5 }]
  ])("%s is read, and written back the same", (text, move) => {
    const read = parseMove(text);

    expect(read).toEqual(move);
    expect(read && moveText(read)).toBe(text);
  });

  it.each([
    "", "t", "21", "x1", "T1", "t-1", "t1.5", "t28", "p28", "t100", "t1+2", "p1+2", "m1", "m1+", "m+1", "m1+28",
    "m28+1", "m1+100", "m100+1", "m4+4", "m1+2+3", " t1", "t1 ", "t1\n"
  ])("%j is not a move", (text) => {
    expect(parseMove(text)).toBeNull();
  });
});
