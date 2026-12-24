import { tileTotalValue } from "@domino-poker/core";
import { dayDeal, solve, type Position } from "@domino-poker/core/pyramid";
import { describe, expect, it } from "vitest";

import { clockText, hintOf, madeHint, PAIR_SUM } from "../../lib/pyramid/hint";
import { newTable, step, type TableState } from "../../lib/pyramid/table";
import { pyramidTexts } from "../../lib/pyramid/texts";

/* The bottom row, positions 21 to 27: 0-0, 4-4, 2-5, 1-3, 0-2, 1-5, 0-5. */
const { deal } = dayDeal("day-a");
const t = pyramidTexts("en");

/** A number touches the tile there; "pocket" and "undo" press those. */
const after = (...presses: readonly (Position | "pocket" | "undo")[]): TableState =>
  presses.reduce<TableState>((state, press) => step(state, typeof press === "number" ? { kind: "touch", at: press } : { kind: press }), newTable(deal, 2));

describe("the sum's line", () => {
  it("says what to look for while nothing is picked", () => {
    expect(hintOf(after(), t)).toEqual({ kind: "idle", line: null, words: "Find two that make 12" });
  });

  it("counts the picked tile's points and what goes with it", () => {
    expect(hintOf(after(22), t)).toEqual({ kind: "lit", line: { first: 8, second: 4, make: 12 }, words: "Touch a lit tile" });
  });

  it("offers a pocket when no partner is free, and only while there is one for the tile", () => {
    const line = { first: 2, second: 10, make: 12 };
    expect(hintOf(after(25), t)).toEqual({ kind: "none", line, words: "No free 10. Park it?" });
    expect(hintOf(after(25, "pocket", 25), t)).toEqual({ kind: "none", line, words: "No free 10" });
    expect(hintOf(after(23, "pocket", 26, "pocket", 25), t)).toEqual({ kind: "none", line, words: "No free 10" });
  });

  it("says a dead end, also while a tile is picked there", () => {
    const stuck = after(21, 22, "pocket", 15, 22, 23, 27, 16, "pocket", 10, "pocket");
    const said = { kind: "stuck", line: "No move is left", words: "Undo, or start over." };
    expect(hintOf(stuck, t)).toEqual(said);
    expect(hintOf(step(stuck, { kind: "touch", at: 24 }), t)).toEqual(said);
  });

  it("is empty once all is cleared", () => {
    const moves = solve(deal, 2)!.line.flatMap((move) => (move.kind === "pair" ? [move.at, move.with] : move.kind === "park" ? [move.at, "pocket" as const] : [move.at]));
    expect(hintOf(after(...moves), t)).toBeNull();
  });

  it("names a sum that every pair of the game has", () => {
    const pairs = solve(deal, 2)!.line.filter((move) => move.kind === "pair");
    const make = pairs.map((move) => tileTotalValue(deal[move.at]!) + tileTotalValue(deal[move.with]!));
    expect(new Set(make)).toEqual(new Set([PAIR_SUM]));
  });
});

describe("what stands there for a moment after tiles have gone", () => {
  it("is the sum the pair made, in the order it was touched", () => {
    expect(madeHint(after(24, 22), t)).toEqual({ kind: "pair", line: { first: 4, second: 8, make: 12 }, words: null });
  });

  it("is the tile that went alone", () => {
    expect(madeHint(after(21), t)).toEqual({ kind: "alone", line: "0-0 goes alone", words: null });
  });

  it("is nothing after anything else", () => {
    for (const state of [after(), after(22), after(22, "pocket"), after(21, "undo"), after(15)]) {
      expect(madeHint(state, t)).toBeNull();
    }
  });
});

describe("a time", () => {
  it.each([
    [0, "0:00"],
    [59_999, "0:59"],
    [131_000, "2:11"],
    [3_599_999, "59:59"],
    [3_600_000, "1:00:00"],
    [3_731_000, "1:02:11"],
    [65_000_000, "18:03:20"]
  ])("of %i ms is %s", (ms, text) => {
    expect(clockText(ms)).toBe(text);
  });

  it("is never below zero, when this device's clock is behind the server's", () => {
    expect(clockText(-1_500)).toBe("0:00");
  });
});
