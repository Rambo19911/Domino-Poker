import { parseCrest, type CrestLayers, type Picture } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { asLight, crestLight } from "../../lib/crystal/crestLight";

/** A crest made of light. Its parts are plain squares here, so that each point can be told. */

type Point = readonly [red: number, green: number, blue: number, cover: number];
const square = (side: number, point: Point): Picture => ({ width: side, height: side, data: Uint8ClampedArray.from({ length: side * side * 4 }, (_, at) => point[at % 4]!) });
const at = ({ data, width }: Picture, x: number, y: number): readonly number[] => [...data.slice((y * width + x) * 4, (y * width + x + 1) * 4)];
const lightness = ([red = 0, green = 0, blue = 0]: readonly number[]): number => 0.2126 * red + 0.7152 * green + 0.0722 * blue;
const lit = (point: Point, least = 0.5) => at(asLight(square(2, point), { least, most: 1, own: 0.55, bright: 1.5 }), 1, 1);

/** Round, green, with an owl; the second in a laurel. */
const [PLAIN, LAURELLED] = [parseCrest("2-1-1-1-9-1-v1")!, parseCrest("2-1-1-1-9-6-v1")!];
const partsOf = (side: number, more: Partial<CrestLayers<Picture>> = {}): CrestLayers<Picture> => ({
  shield: { light: square(side, [200, 200, 200, 255]), gloss: square(side, [0, 0, 0, 0]) },
  pattern: null,
  frame: square(side, [220, 170, 70, 0]),
  figure: square(side, [220, 170, 70, 255]),
  laurel: null,
  ...more
});
const NEVER = (): boolean => false;

describe("a picture as light", () => {
  it("lets the table through where it is dark, and covers it where it is bright", () => {
    const [dark, bright] = [lit([20, 20, 20, 255], 0.2), lit([250, 240, 220, 255], 0.2)];
    expect(dark[3]).toBeLessThan(90);
    expect(bright[3]).toBeGreaterThan(220);
    expect(lightness(bright)).toBeGreaterThan(lightness(dark) + 60);
  });

  it("is nothing where the picture has nothing, and half where it has half", () => {
    expect(lit([250, 250, 250, 0])[3]).toBe(0);
    expect(Math.abs(lit([250, 250, 250, 128])[3]! - lit([250, 250, 250, 255])[3]! / 2)).toBeLessThan(3);
  });

  it("keeps two teams apart: green stays greener than red, though both are light of the same lamp", () => {
    const [green, red] = [lit([18, 137, 93, 255]), lit([181, 32, 58, 255])];
    expect(green[1]! - green[0]!).toBeGreaterThan(30);
    expect(red[0]! - red[1]!).toBeGreaterThan(60);
  });

  it("is violet in its shadows, and nearly white where it shines", () => {
    const [shadow, shine] = [lit([25, 25, 25, 255]), lit([255, 255, 255, 255])];
    expect(shadow[2]! - shadow[1]!).toBeGreaterThan(40);
    expect(Math.min(...shine)).toBeGreaterThan(240);
  });
});

describe("a crest of light", () => {
  it("has its field, its frame and its figure each by itself, the figure where it stands on the shield", async () => {
    const { laurel, field, frame, figure } = (await crestLight(partsOf(20), PLAIN, NEVER))!;
    expect(laurel).toBeNull();
    for (const one of [field, frame, figure]) expect([one.width, one.height]).toEqual([20, 20]);
    expect([at(figure, 10, 10)[3]! > 150, at(figure, 0, 0)[3], at(field, 0, 0)[3]! > 0, at(frame, 0, 0)[3]]).toEqual([true, 0, true, 0]);
    // The field has the colour that the team has chosen.
    expect(at(field, 0, 0)[1]).toBeGreaterThan(at(field, 0, 0)[0]! + 30);
  });

  it("is smaller in a laurel, in all its layers", async () => {
    const { laurel, field, frame, figure } = (await crestLight(partsOf(40, { laurel: square(40, [30, 160, 60, 255]), frame: square(40, [220, 170, 70, 255]) }), LAURELLED, NEVER))!;
    expect(at(laurel!, 1, 1)[3]).toBeGreaterThan(0);
    for (const one of [field, frame, figure]) expect([at(one, 1, 1)[3], at(one, 20, 19)[3]! > 0]).toEqual([0, true]);
  });

  it("is given up as soon as nobody waits for it", async () => {
    let asked = 0;
    expect(await crestLight(partsOf(4), PLAIN, () => ++asked === 2)).toBeNull();
    expect(asked).toBe(2);
  });
});
