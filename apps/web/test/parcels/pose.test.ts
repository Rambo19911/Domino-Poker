import { describe, expect, it } from "vitest";

import { arrivalPose, calledPose, lifted, openingPose, openPose, REST, settleLasts, settlingPose, STIRS, stirLasts, stirPose, wayBack, wayTo, type Pose } from "../../lib/parcels/pose";
import { PARCEL_KINDS } from "../../lib/parcels/parcelKind";
import { WRAPPINGS } from "../../lib/parcels/wrappings";

const NAMES = ["x", "y", "turn", "wide", "tall", "lid", "tilt", "bow", "leak"] as const;
const numbers = (pose: Pose): readonly number[] => NAMES.map((name) => pose[name]);
/** The furthest a pose is from another in any of its numbers. */
const between = (one: Pose, other: Pose): number => Math.max(...NAMES.map((name) => Math.abs(one[name] - other[name])));

describe("a stir", () => {
  // The motion the owner agreed on, as its pattern moves: x, y, turn, wide, tall, lid, tilt, bow, leak.
  it.each([
    [0, 60, [0, 0, 0, 1.0487, 0.9513, 0, 0, 0, 0]],
    [0, 130, [0, 0, 0, 0.95, 1.05, 0, 0, 0, 0]],
    [0, 300, [0, -0.105, 0.075, 0.975, 1.025, 0.0332, 0, -0.16, 0.431]],
    [0, 520, [0, 0, 0.034, 1.0317, 0.9683, 0.0291, 0, 0.1506, 0.3785]],
    [0, 700, [0, 0, -0.0146, 1.0205, 0.9795, 0.0076, 0, -0.0729, 0.0993]],
    [1, 100, [0.0008, 0, 0.0191, 1, 1, 0.0115, -0.0025, -0.0581, 0.1731]],
    [1, 350, [-0.0056, 0, 0.0267, 1, 1, 0.0314, -0.028, 0.1065, 0.4704]],
    [1, 700, [0.0077, 0, -0.0338, 1, 1, 0.0105, -0.0253, -0.0027, 0.1572]],
    [2, 100, [0, 0, 0, 0.9727, 1.0273, 0.102, 0.0638, 0.0911, 0.9182]],
    [2, 700, [0, 0, 0, 0.97, 1.03, 0.1161, 0.07, 0.1, 1]],
    [2, 960, [0, 0, 0, 0.9775, 1.0225, 0.0882, 0.0525, 0.075, 0.7937]],
    [2, 1050, [0, 0, 0, 1.043, 0.957, 0.0164, 0, 0.122, 0.1472]]
  ])("%i moves as agreed %i ms after it began", (nth, ms, agreed) => {
    numbers(stirPose(nth, ms)).forEach((value, at) => expect(value, NAMES[at]).toBeCloseTo(agreed[at]!, 3));
  });

  it.each([0, 1, 2])("%i ends where it began, so nothing jumps when the pictures stop", (nth) => {
    expect(between(stirPose(nth, 0), REST)).toBeLessThan(0.001);
    expect(between(stirPose(nth, stirLasts(nth)), REST)).toBeLessThan(0.01);
  });

  it("goes round the three ways, and to the other side each time", () => {
    expect([0, 1, 2, 3, 4].map(stirLasts)).toEqual([1_350, 1_150, 1_500, 1_350, 1_150]);
    const [right, left] = [stirPose(0, 300), stirPose(3, 300)];
    expect([left.turn, left.bow, left.y]).toEqual([-right.turn, -right.bow, right.y]);
    expect(STIRS).toHaveLength(3);
  });
});

describe("a parcel that comes", () => {
  it("drops from above its place, and has landed before it waits", () => {
    expect(arrivalPose(0).y).toBe(-1.5);
    expect(arrivalPose(200).y).toBeGreaterThan(arrivalPose(100).y);
    expect(arrivalPose(340)).toMatchObject({ y: 0, tall: 0.8 });
    expect(between(arrivalPose(640), REST)).toBeLessThan(0.05);
  });

  it("lifts its lid for the pointer, as far as the pointer is near", () => {
    expect(lifted(REST, 0, 1_234)).toEqual(REST);
    const [half, whole] = [lifted(REST, 0.5, 0), lifted(REST, 1, 0)];
    expect([half.lid, whole.lid, whole.leak]).toEqual([0.0425, 0.085, 0.85]);
    expect(whole.bow).toBeCloseTo(0.07, 9);
    // The light of a stir under way is not put out by it.
    expect(lifted({ ...REST, leak: 0.95 }, 1, 0).leak).toBe(0.95);
  });
});

describe.each(PARCEL_KINDS)("the opening of the %s", (kind) => {
  const { middle, burst } = WRAPPINGS[kind];

  it("goes from its place to where it opens, and stays there until the lid jumps", () => {
    expect(wayTo(kind, 0)).toEqual({ along: 0, down: 0, grown: 0 });
    for (const ms of [middle === undefined ? 190 : 460, burst]) expect(wayTo(kind, ms)).toEqual({ along: 1, down: 1, grown: 1 });
    // Slowly first, and then fast.
    const half = wayTo(kind, middle === undefined ? 95 : 230);
    expect([half.along, half.down < 0.35]).toEqual([0.5, true]);
    expect(half.grown).toBe(middle === undefined ? half.along : half.down);
  });

  it("draws itself together before the lid jumps, and light falls out", () => {
    const last = openingPose(kind, burst);
    expect(last.leak).toBe(1);
    expect(last.tall).toBeLessThan(0.83);
    expect(last.tall + last.wide).toBe(2);
  });

  it("knocks on while the answer is not there, draws itself together once it is, and never jumps", () => {
    const { draws } = WRAPPINGS[kind];
    const cameAt = 4_000;
    const at = (ms: number): Pose => openingPose(kind, ms, ms < cameAt ? null : cameAt + draws);
    let furthest = 0;
    // From where it stands before the last jump of its own, so that a knock is told from a break.
    for (let ms = burst; ms < cameAt + draws; ms += 2) furthest = Math.max(furthest, between(at(ms), at(ms + 2)));
    expect(furthest).toBeLessThan(0.06);
    const turns = Array.from({ length: 200 }, (_, nth) => at(3_000 + nth * 5).turn);
    expect(Math.max(...turns)).toBeGreaterThan(0.03);
    expect(Math.min(...turns)).toBeLessThan(-0.03);
    // As fast after three seconds as after one.
    const swings = (from: number): number => Array.from({ length: 250 }, (_, nth) => Math.sign(at(from + nth * 2).turn)).filter((sign, nth, all) => nth > 0 && sign !== all[nth - 1]).length;
    expect(Math.abs(swings(3_000) - swings(burst + 200))).toBeLessThanOrEqual(1);
    const last = at(cameAt + draws);
    expect([last.leak, last.tall < 0.84]).toEqual([1, true]);
  });

  it("goes back the way it came when nothing came, and stands there as it waits", () => {
    const lasts = settleLasts(kind);
    expect(wayBack(kind, 0)).toEqual({ along: 1, down: 1, grown: 1 });
    expect(wayBack(kind, lasts / 2)).toEqual(wayTo(kind, lasts / 2));
    expect(wayBack(kind, lasts)).toEqual({ along: 0, down: 0, grown: 0 });
    expect(between(settlingPose(kind, lasts), REST)).toBeLessThan(0.001);
  });

  it("springs up as the lid jumps, and its light goes out with it", () => {
    expect(openPose(0, 0).tall).toBeCloseTo(0.83, 9);
    expect(openPose(60, 0).tall).toBeGreaterThan(1.01);
    expect([openPose(0, 0).leak, openPose(5_000, 0).leak, openPose(5_000, 1).leak].map((leak) => Number(leak.toFixed(3)))).toEqual([1, 0.45, 0]);
    expect(openPose(9_999, 0).tall).toBeCloseTo(1, 9);
  });
});

describe("a knocking parcel", () => {
  it("knocks in its place while another one is open, harder and harder, and never jumps", () => {
    expect(between(calledPose(0), REST)).toBeLessThan(0.26);
    const strongest = (from: number): number => Math.max(...Array.from({ length: 100 }, (_, nth) => Math.abs(calledPose(from + nth * 2).turn)));
    expect(strongest(1_600)).toBeGreaterThan(2 * strongest(0));
    for (let ms = 0; ms < 6_000; ms += 2) expect(between(calledPose(ms), calledPose(ms + 2))).toBeLessThan(0.06);
  });

  it("knocks faster and faster", () => {
    const turns = (from: number, to: number): number => {
      let changes = 0;
      for (let ms = from; ms < to; ms += 2) if (Math.sign(openingPose("casket", ms).turn) !== Math.sign(openingPose("casket", ms + 2).turn)) changes += 1;
      return changes;
    };
    expect(turns(930, 1_200)).toBeGreaterThan(turns(470, 740));
  });

  it("the small one does not: it opens at once", () => {
    for (let ms = 190; ms <= 330; ms += 10) expect(openingPose("small", ms)).toMatchObject({ turn: 0, lid: 0, tilt: 0 });
  });
});
