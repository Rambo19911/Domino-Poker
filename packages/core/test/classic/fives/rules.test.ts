import { describe, expect, it } from "vitest";
import { CLASSIC_CONFIG, FIVES_CONFIG, fives, type Pip, type Tile } from "../../../src/classic";
import golden from "./golden.json";

const { lay, legalPlays, openEnds, playPoints, roundTo5, sumOf } = fives;

const tile = (text: string): Tile => {
  const [side1, side2] = text.split("-").map(Number) as [Pip, Pip];
  return { side1, side2 };
};

/** The table after every play of a golden list. Which seat plays does not matter to these rules. */
function tablesOf(plays: readonly (readonly (string | null)[])[]): readonly (readonly fives.LaidTile[])[] {
  let laid: readonly fives.LaidTile[] = [];
  return plays.map(([text, arm]) => {
    const played = tile(text ?? "");
    const end = (arm ?? "left") as fives.Arm;
    expect(legalPlays([played], laid)).toContainEqual({ tile: played, end });
    laid = lay(laid, { tile: played, end }, 0);
    return laid;
  });
}

const armsFor = (text: string, laid: readonly fives.LaidTile[]): readonly fives.Arm[] =>
  legalPlays([tile(text)], laid).map((play) => play.end);

describe("the golden tables", () => {
  it.each(golden.tables)("$id", ({ plays, after, ends, legal }) => {
    const tables = tablesOf(plays);
    const last = tables.at(-1) ?? [];

    expect(tables.map((laid) => [sumOf(laid), playPoints(sumOf(laid))])).toEqual(after);
    expect(Object.fromEntries(Object.entries(openEnds(last)).map(([arm, end]) => [arm, [end.pip, end.counts]]))).toEqual(ends);
    for (const [text, arms] of Object.entries(legal ?? {})) {
      expect(armsFor(text, last), text).toEqual(arms);
    }
  });
});

it("the side arms wait while the spinner is the last tile on either side", () => {
  const plain = lay([], { tile: tile("3-5"), end: "left" }, 0);
  expect(Object.keys(openEnds(lay(plain, { tile: tile("3-3"), end: "left" }, 1)))).toEqual(["left", "right"]);
  expect(Object.keys(openEnds(lay(plain, { tile: tile("5-5"), end: "right" }, 1)))).toEqual(["left", "right"]);
});

describe("an empty table", () => {
  it("has no ends and no sum, and takes any tile once", () => {
    expect(openEnds([])).toEqual({});
    expect(sumOf([])).toBe(0);
    expect(legalPlays([tile("1-2"), tile("5-5")], [])).toEqual([
      { tile: tile("1-2"), end: "left" },
      { tile: tile("5-5"), end: "left" }
    ]);
  });
});

describe("lay", () => {
  it("keeps the order of play, who played, and which number touches the arm", () => {
    const first = lay([], { tile: tile("4-6"), end: "left" }, 2);
    const second = lay(first, { tile: tile("3-4"), end: "left" }, 3);
    expect(lay(second, { tile: tile("6-6"), end: "right" }, 0)).toEqual([
      { arm: null, near: 4, far: 6, seat: 2 },
      { arm: "left", near: 4, far: 3, seat: 3 },
      { arm: "right", near: 6, far: 6, seat: 0 }
    ]);
  });

  it("refuses an arm that is not open and a tile that does not fit", () => {
    const laid = lay([], { tile: tile("4-6"), end: "left" }, 0);
    expect(() => lay(laid, { tile: tile("4-1"), end: "up" }, 1)).toThrow("4-1 does not fit up");
    expect(() => lay(laid, { tile: tile("4-1"), end: "right" }, 1)).toThrow("4-1 does not fit right");
  });
});

it("rounds the pips of the hands to the nearest five", () => {
  expect([10, 11, 12, 13, 14, 15].map(roundTo5)).toEqual([10, 10, 10, 15, 15, 15]);
});

it("plays to 150 where Classic plays to 100, with the same hand, range and times", () => {
  const { target, ...rest } = FIVES_CONFIG;
  expect(target).toEqual({ ...CLASSIC_CONFIG.target, default: 150 });
  expect(CLASSIC_CONFIG).toMatchObject(rest);
});
