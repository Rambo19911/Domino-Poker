import { WHEEL_FIELDS, WHEEL_RING, type WheelStop } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { angleAt, AT_REST, heardPegs, pointerPush, spinSteps, turnTo, type WheelTurn } from "../../lib/daily/wheelMotion";

/** The field under the pointer, and how far its middle is from it, in fields. */
function underPointer(angle: number, fields: number): { readonly field: number; readonly off: number } {
  const turned = -angle / (360 / fields);
  const nearest = Math.round(turned);
  return { field: ((nearest % fields) + fields) % fields, off: Math.abs(turned - nearest) };
}

const middle = () => 0.5;
const DISC = turnTo({ sector: 6 }, 0, middle);
const RING = turnTo({ ring: 4 }, 0, middle);
const speedAt = (turn: WheelTurn, ms: number): number => angleAt(turn, ms + 1) - angleAt(turn, ms);

describe("where a turn ends", () => {
  const stops: readonly (readonly [string, WheelStop, number, number])[] = [
    ...WHEEL_FIELDS.map((_, sector) => [`field ${sector} of the wheel`, { sector }, sector, WHEEL_FIELDS.length] as const),
    ...WHEEL_RING.map((_, ring) => [`field ${ring} of the ring`, { ring }, ring, WHEEL_RING.length] as const)
  ];

  it.each(stops)("%s lies under the pointer, not far from its middle, wherever the turn began", (_, stop, field, fields) => {
    for (const from of [0, 77.5, 4_000]) {
      for (const drawn of [0, 0.5, 0.999]) {
        const turn = turnTo(stop, from, () => drawn);
        const end = underPointer(angleAt(turn, turn.ms), fields);
        expect(end.field).toBe(field);
        expect(end.off).toBeLessThanOrEqual(0.3 + 1e-9);
      }
    }
  });

  it("is not always the middle of the field", () => {
    const ends = [0, 0.5, 0.999].map((drawn) => underPointer(turnTo({ sector: 3 }, 0, () => drawn).to, 12).off);
    expect(ends.map((off) => off.toFixed(1))).toEqual(["0.3", "0.0", "0.3"]);
  });
});

describe("the way there", () => {
  it.each([
    ["the wheel", DISC, 4_600, 5],
    ["the ring", RING, 4_200, 4]
  ])("%s turns forward all its time, and the last bit to the field", (_, turn, ms, turns) => {
    expect(turn.ms).toBe(ms);
    expect(turn.to - turn.from).toBeGreaterThanOrEqual(360 * turns);
    expect(turn.to - turn.from).toBeLessThan(360 * (turns + 1));
    for (let at = 0; at < ms; at += 50) expect(angleAt(turn, at + 50)).toBeGreaterThan(angleAt(turn, at));
  });

  it("starts quickly, brakes to nothing, and jumps nowhere", () => {
    expect(angleAt(DISC, 0)).toBe(DISC.from);
    expect(speedAt(DISC, 0)).toBeLessThan(speedAt(DISC, 270));
    expect(speedAt(DISC, 280)).toBeGreaterThan(speedAt(DISC, 2_000));
    // Where the braking begins (after 276 ms) its speed is not felt to change.
    expect(speedAt(DISC, 280) / speedAt(DISC, 270)).toBeCloseTo(0.9, 1);
    expect(speedAt(DISC, 4_590)).toBeLessThan(0.001);
    for (let at = 0; at < DISC.ms; at += 1) expect(speedAt(DISC, at)).toBeLessThan(2);
  });

  it("stands still before its beginning and after its end", () => {
    expect(angleAt(DISC, -10)).toBe(DISC.from);
    expect(angleAt(DISC, 60_000)).toBe(DISC.to);
  });
});

describe("the pegs", () => {
  it("are each heard when they are slow, and every second one while more than 15 pass in a second", () => {
    const heard = heardPegs(DISC);
    const passed = Math.floor((DISC.to + 15) / 30);
    const gaps = heard.map((at, nth) => at - (heard[nth - 1] ?? -Infinity));
    expect(heard.length).toBeLessThan(passed);
    expect(heard.length).toBeGreaterThan(passed / 2);
    // Two fast ones never follow each other: 44 pass in the fastest second.
    expect(Math.min(...gaps)).toBeGreaterThan(40);

    // The last ones: every border that passes the pointer is heard.
    const borders = heard.slice(-6).map((at) => (angleAt(DISC, at) + 15) / 30);
    borders.forEach((border) => expect(border - Math.floor(border)).toBeLessThan(0.05));
    expect(borders.map(Math.floor)).toEqual([5, 4, 3, 2, 1, 0].map((left) => passed - left));
  });

  it("push the pointer up to 20 degrees, and let it fall back", () => {
    // A border of the wheel is at the pointer at 15 degrees.
    expect([5, 12.5, 15, 17, 20].map((angle) => pointerPush(DISC, angle))).toEqual([0, 10, 20, 10, 0]);
    expect(pointerPush(DISC, DISC.to)).toBe(0);
    for (const drawn of [0, 0.999]) {
      const { to } = turnTo({ sector: 2 }, 0, () => drawn);
      expect(pointerPush(DISC, to)).toBe(0);
    }
  });

  it("are not on the ring: its borders only move the pointer a little", () => {
    expect([20, 22.5, 25.5, 28.5].map((angle) => pointerPush(RING, angle))).toEqual([0, 8, 4, 0]);
  });
});

describe("the steps of a spin", () => {
  const steps = (stops: readonly WheelStop[]) =>
    spinSteps(stops, AT_REST, middle).map(({ phase, sound, turn, ms }) => [phase.kind, turn === undefined ? "stands" : turn.ring ? "ring" : "wheel", ms, ...(sound ? [sound] : [])]);

  it("are one turn for one field", () => {
    expect(steps([{ sector: 6 }])).toEqual([["turning", "wheel", 4_600]]);
  });

  it("tell of the new spin before it turns again", () => {
    expect(steps([{ sector: 5 }, { sector: 5 }, { sector: 1 }])).toEqual([
      ["turning", "wheel", 4_600],
      ["respin", "stands", 1_100, "wheelPrize"],
      ["turning", "wheel", 4_600],
      ["respin", "stands", 1_100, "wheelPrize"],
      ["turning", "wheel", 4_600]
    ]);
  });

  it("stand on 0-0, let the ring grow and wait, and turn it", () => {
    expect(steps([{ sector: 0 }, { ring: 4 }])).toEqual([
      ["turning", "wheel", 4_600],
      ["turning", "stands", 700],
      ["ringOpens", "stands", 1_400, "wheelRing"],
      ["ringOpens", "ring", 4_200]
    ]);
    expect(spinSteps([{ sector: 0 }, { ring: 4 }], AT_REST, middle)[1]!.phase).toEqual({ kind: "turning", at: { ring: false, field: 0 } });
  });

  it("turn the ring at once in a golden spin", () => {
    expect(steps([{ ring: 4 }])).toEqual([["turning", "ring", 4_200]]);
    expect(spinSteps([{ ring: 4 }], AT_REST, middle)[0]!.phase).toEqual({ kind: "turning", at: { ring: true, field: null } });
  });

  it("begin each turn where the one before it ended, and leave the wheel where it stood when the ring turns", () => {
    const [first, , second] = spinSteps([{ sector: 5 }, { sector: 0 }, { ring: 2 }], { wheel: 40, ring: 7 }, middle);
    expect(first!.turn!.from).toBe(40);
    expect(second!.turn!.from).toBe(first!.turn!.to);
    const last = spinSteps([{ sector: 5 }, { sector: 0 }, { ring: 2 }], { wheel: 40, ring: 7 }, middle).at(-1)!;
    expect(last.turn!.from).toBe(7);
    expect(last.angles).toEqual({ wheel: second!.turn!.to, ring: last.turn!.to });
  });
});
