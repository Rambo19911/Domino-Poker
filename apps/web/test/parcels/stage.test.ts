import { describe, expect, it } from "vitest";

import { PARCEL_KINDS } from "../../lib/parcels/parcelKind";
import { coinAt, throwCoins } from "../../lib/parcels/flight";
import { mouthOf, ownSize, stageOf, standingAt, type Measured } from "../../lib/parcels/stage";
import { PICTURE_SIDE, WRAPPINGS } from "../../lib/parcels/wrappings";

const COMPUTER: Measured = { width: 1366, height: 768, phone: false, home: { x: 675, y: 67 }, tall: 52, place: { left: 642, right: 708 }, row: { left: 642, right: 708 }, purse: { x: 1156, y: 603 } };
const PHONE: Measured = { width: 390, height: 844, phone: true, home: { x: 103, y: 274 }, tall: 46, place: { left: 77, right: 129 }, row: { left: 77, right: 129 }, purse: { x: 160, y: 256 } };
/** The `nth` of so many beside one another, the first at the right end; the buttons begin `end` px from the left. */
const among = (size: Measured, wide: number, end: number, many: number, nth: number): Measured => ({
  ...size,
  home: { x: end - wide * (nth + 0.5), y: size.home.y },
  place: { left: end - wide * (nth + 1), right: end - wide * nth },
  row: { left: end - wide * many, right: end }
});

describe("a parcel in its place", () => {
  it.each(PARCEL_KINDS)("%s is as tall as its place and stands on its lower edge", (kind) => {
    const { top, low, foot } = WRAPPINGS[kind];
    const own = ownSize(kind, 52);
    const corner = standingAt(kind, { x: 100, y: 67 }, own).y - (foot[1] / PICTURE_SIDE) * own;
    expect(corner + top * own).toBeCloseTo(67 - 52, 9);
    expect(corner + low * own).toBeCloseTo(67, 9);
  });
});

describe("the words of the small one", () => {
  const words = (measured: Measured) => stageOf("small", measured).words!;

  it("stand to the left of it when it is alone, and under it on a phone", () => {
    expect([words(COMPUTER), words(PHONE)]).toEqual([{ x: 612, y: 58, to: "left" }, { x: 103, y: 280, to: "both" }]);
    expect(stageOf("club", COMPUTER).words).toBeUndefined();
  });

  it("stand to the left of the whole row, at one place whichever of it is open", () => {
    for (const many of [2, 5, 8]) for (let nth = 0; nth < many; nth++) expect(words(among(COMPUTER, 66, 898, many, nth))).toEqual({ x: 898 - 66 * many - 30, y: 58, to: "left" });
  });

  it("stand under the row where there is no room beside it: at the open one, on the side that has room", () => {
    // A window 1024 px wide, full of boxes.
    const at = (nth: number) => words(among({ ...COMPUTER, width: 1024 }, 66, 556, 8, nth));
    expect([0, 3, 4, 7].map(at)).toEqual([{ x: 443, y: 58, to: "left" }, { x: 245, y: 58, to: "left" }, { x: 367, y: 58, to: "right" }, { x: 169, y: 58, to: "right" }]);
    for (let nth = 0; nth < 8; nth++) {
      const { x, to } = at(nth);
      expect(to === "left" ? x - 210 : x + 210).toBeGreaterThanOrEqual(12);
      expect(to === "left" ? x : x + 210).toBeLessThanOrEqual(1_012);
    }
  });

  it("stand under both on a phone, at one place, and neither they nor the coins that lie there are over the other box", () => {
    const [first, second] = [0, 1].map((nth) => stageOf("small", among(PHONE, 52, 118, 2, nth)));
    expect([first!.words, second!.words]).toEqual([{ x: 92, y: 338, to: "both" }, { x: 92, y: 338, to: "both" }]);
    for (const stage of [first!, second!]) for (const coin of throwCoins("small", stage)) expect(coinAt(coin, 60_000)!.y - coin.radius).toBeGreaterThan(PHONE.home.y);
  });
});

describe("a small one on a phone that has been turned", () => {
  it("is in the window with its words, although its place is not", () => {
    const { open, words } = stageOf("small", { ...PHONE, home: { x: -60, y: 60 }, place: { left: -86, right: -34 }, row: { left: -190, right: 18 } });
    expect([open.x, words!.x]).toEqual([40, 70]);
  });
});

describe("where it opens", () => {
  it("is the middle of the window for all but the small one, in the size agreed for this window", () => {
    expect(stageOf("casket", COMPUTER)).toMatchObject({ scale: 1, left: 0, top: 0, open: { x: 683, y: 652 }, size: 500, coin: 27, aside: 0.53, purse: { x: 1156, y: 603 } });
    expect(stageOf("casket", COMPUTER).hundredth).toBeCloseTo(13.66, 9);
    expect(stageOf("casket", PHONE)).toMatchObject({ scale: 1, left: 0, top: 0, open: { x: 178, y: 640 }, size: 330, coin: 20.25, aside: 0.4 });
  });

  it("is beside its place for the small one, and as large in every window", () => {
    expect(stageOf("small", COMPUTER)).toMatchObject({ scale: 1, open: { x: 675, y: 116 }, size: 118, coin: 14 });
    expect(stageOf("small", { ...COMPUTER, width: 2560, height: 1440 })).toMatchObject({ scale: 1, left: 0, top: 0, open: { x: 675, y: 116 }, size: 118 });
    expect(stageOf("small", PHONE)).toMatchObject({ open: { x: 103, y: 262 }, size: 92 });
  });

  it("grows with the window, and stays in its middle whatever its shape", () => {
    const wide = stageOf("club", { ...COMPUTER, width: 2732, height: 900 });
    expect(wide.scale).toBeCloseTo(900 / 768, 9);
    expect([wide.left + wide.scale * 683, wide.top]).toEqual([1366, 0]);
    const tall = stageOf("club", { ...COMPUTER, width: 1024, height: 1000 });
    expect([tall.left, tall.top * 2 + tall.scale * 768]).toEqual([0, 1000]);
  });

  it("leaves from its place and ends at the purse, wherever the window's edge is", () => {
    const measured = { ...COMPUTER, width: 1920, height: 1200 };
    const stage = stageOf("egg", measured);
    const onPage = ({ x, y }: { readonly x: number; readonly y: number }): readonly number[] => [stage.left + stage.scale * x, stage.top + stage.scale * y];
    expect(onPage(stage.purse).map(Math.round)).toEqual([1156, 603]);
    const own = ownSize("egg", 52);
    expect(stage.own * stage.scale).toBeCloseTo(own, 9);
    expect(onPage(stage.home)[1]).toBeCloseTo(standingAt("egg", measured.home, own).y, 9);
  });

  it("has its mouth over where it stands", () => {
    const stage = stageOf("club", COMPUTER);
    expect(mouthOf("club", stage)).toEqual({ x: 683, y: 652 - ((512.4 - 337.8) / 640) * 440 });
  });
});
