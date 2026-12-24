import { getFullSet, tileKey } from "@domino-poker/core";
import { describe, expect, it } from "vitest";

import { pyramidDealText, pyramidFinishSchema, readPyramidDeal } from "../src/index.js";

const BODY = { day: "20261224", moves: ["t21", "p22", "m21+25", "m9+3"], undos: 0 };
const takes = (over: object): boolean => pyramidFinishSchema.safeParse({ ...BODY, ...over }).success;

describe("the body of a finished pyramid", () => {
  it("is a day, moves and undos", () => {
    expect(pyramidFinishSchema.parse(BODY)).toEqual(BODY);
    expect(takes({ undos: 9_999, moves: [] })).toBe(true);
    for (const missing of ["day", "moves", "undos"]) expect(takes({ [missing]: undefined }), missing).toBe(false);
  });

  it("has a day of eight digits", () => {
    for (const day of ["2026122", "202612244", "2026-12-24", " 20261224", 20261224]) expect(takes({ day }), `${day}`).toBe(false);
  });

  it("has at most the 41 moves of the longest game", () => {
    expect(takes({ moves: Array.from({ length: 41 }, () => "p1") })).toBe(true);
    expect(takes({ moves: Array.from({ length: 42 }, () => "p1") })).toBe(false);
  });

  it("has moves of the three forms only", () => {
    for (const move of ["", "t", "x21", "t211", "p", "m21", "m21+", "m+2", "m211+2", "m2+211", "m1+2+3", "t2+3", "at21", "t21 ", "m21+25x", 21]) {
      expect(takes({ moves: [move] }), `${move}`).toBe(false);
    }
  });

  it("has whole undos from 0 to 9,999", () => {
    for (const undos of [-1, 10_000, 1.5, "1", null]) expect(takes({ undos }), `${undos}`).toBe(false);
  });
});

describe("a pyramid's deal as text", () => {
  it("is the 28 tile keys joined by spaces, and is read back tile by tile", () => {
    const deal = getFullSet().reverse();
    const text = pyramidDealText(deal);
    expect(text.startsWith("6-6 5-6 5-5 ")).toBe(true);
    expect(text.split(" ")).toEqual(deal.map(tileKey));
    expect(readPyramidDeal(text)).toEqual(deal);
  });

  it("is not read when it names a tile that does not exist", () => {
    for (const text of ["", "0-7", "deal"]) expect(() => readPyramidDeal(text), text).toThrow();
  });
});
