import { describe, expect, it } from "vitest";

import { CREST_COLOURS, CREST_PARTS, crestCode, parseCrest, PLAIN_CREST, smallCrest, type CrestDesign } from "../../src/teams/crest.js";
import { composeCrest, crestFiles, enamel, FIGURE_AT, fitted, laidOver, LAUREL_AT, type Picture } from "../../src/teams/crestPicture.js";
import { foundTeamSchema } from "../../src/teams/protocol.js";

type Pixel = readonly [red: number, green: number, blue: number, cover: number];

const picture = (width: number, ...pixels: readonly Pixel[]): Picture => ({ width, height: pixels.length / width, data: Uint8ClampedArray.from(pixels.flat()) });
const pixels = ({ data }: Picture): readonly number[][] => Array.from({ length: data.length / 4 }, (_, n) => [...data.slice(n * 4, n * 4 + 4)]);
const all = (side: number, pixel: Pixel): Picture => picture(side, ...Array.from({ length: side * side }, () => pixel));
const [RED, BLUE] = [[200, 100, 0], [0, 0, 250]] as const;
const CLEAR: Pixel = [0, 0, 0, 0];

describe("the enamel of a crest", () => {
  it("is light times colour plus shine, and keeps the light's own cover", () => {
    const shield = { light: picture(3, [255, 255, 255, 255], [51, 51, 51, 128], [255, 255, 255, 0]), gloss: picture(3, [0, 0, 0, 255], [30, 30, 30, 128], [90, 90, 90, 0]) };
    expect(pixels(enamel(shield, null, RED, BLUE))).toEqual([[200, 100, 0, 255], [70, 50, 30, 128], [0, 0, 0, 0]]);
  });

  it("never shines beyond white", () => {
    const shield = { light: picture(1, [255, 255, 255, 255]), gloss: picture(1, [100, 100, 100, 255]) };
    expect(pixels(enamel(shield, null, RED, BLUE))).toEqual([[255, 200, 100, 255]]);
  });

  it("takes the second colour from a pattern, whose shadow darkens the first, and the shield cuts the pattern off", () => {
    const [white, dark]: readonly Pixel[] = [[255, 255, 255, 255], [0, 0, 0, 255]] as const;
    const shield = { light: picture(4, white!, white!, white!, [255, 255, 255, 0]), gloss: picture(4, dark!, dark!, dark!, CLEAR) };
    const pattern = { light: picture(4, white!, [0, 0, 0, 51], CLEAR, white!), gloss: picture(4, [40, 40, 40, 255], CLEAR, CLEAR, [99, 99, 99, 255]) };
    expect(pixels(enamel(shield, pattern, RED, BLUE))).toEqual([[40, 40, 255, 255], [160, 80, 0, 255], [200, 100, 0, 255], [0, 0, 0, 0]]);
  });
});

describe("one picture over another", () => {
  it("covers by its own cover", () => {
    const below = picture(3, [100, 100, 100, 255], [100, 100, 100, 255], [100, 100, 100, 0]);
    const above = picture(3, [200, 0, 0, 255], [200, 0, 0, 0], [200, 0, 0, 51]);
    expect(pixels(laidOver(below, above, 0, 0))).toEqual([[200, 0, 0, 255], [100, 100, 100, 255], [200, 0, 0, 51]]);
  });

  it("lies where it is put, and leaves the lower one as it was", () => {
    const below = all(3, [1, 1, 1, 255]);
    const above = picture(1, [200, 0, 0, 255], [0, 200, 0, 255]);
    const seen = pixels(laidOver(below, above, 2, 1));
    expect([seen[5], seen[8], seen.filter(([red]) => red === 1).length]).toEqual([[200, 0, 0, 255], [0, 200, 0, 255], 7]);
    expect(pixels(below)).toEqual(pixels(all(3, [1, 1, 1, 255])));
  });

  it("made smaller keeps its colour at a clear edge", () => {
    expect(pixels(fitted(picture(2, [200, 100, 50, 255], CLEAR, [200, 100, 50, 255], CLEAR), 1))).toEqual([[200, 100, 50, 128]]);
  });

  it("made smaller keeps its shape, and what was left stays left", () => {
    const wide = picture(4, ...Array.from({ length: 8 }, (_, n): Pixel => (n % 4 < 2 ? [10, 20, 30, 255] : [200, 210, 220, 255])));
    const small = fitted(wide, 2);
    expect([small.width, small.height]).toEqual([2, 1]);
    const [left, right] = pixels(small);
    expect([left![0]! < 40, right![0]! > 170, left![3], right![3]]).toEqual([true, true, 255, 255]);
  });
});

describe("a whole crest", () => {
  const DESIGN: CrestDesign = { shield: "heater", pattern: "plain", figure: "owl", ground: "ruby", accent: "ivory", frame: "gold" };
  const field = { light: all(100, [255, 255, 255, 255]), gloss: all(100, [0, 0, 0, 255]) };
  const clear = all(100, CLEAR);
  const at = (crest: Picture, x: number, y: number) => pixels(crest)[Math.round(y) * crest.width + Math.round(x)];
  const RUBY = [...CREST_COLOURS.ruby, 255];

  it("has its figure over the frame, where the shield wants it", () => {
    for (const shield of CREST_PARTS.shield) {
      const crest = composeCrest({ shield: field, pattern: null, frame: all(100, [5, 5, 5, 255]), figure: all(5, [9, 8, 7, 255]), laurel: null }, { ...DESIGN, shield });
      const { x, y, side } = FIGURE_AT[shield];
      const [left, top] = [(x - side / 2) * 100, (y - side / 2) * 100];
      expect([at(crest, x * 100, y * 100), at(crest, left + 2, y * 100), at(crest, x * 100, top + 2)], shield).toEqual([[9, 8, 7, 255], [9, 8, 7, 255], [9, 8, 7, 255]]);
      expect([at(crest, left - 2, y * 100), at(crest, x * 100, top - 2), at(crest, 0, 0)], shield).toEqual([[5, 5, 5, 255], [5, 5, 5, 255], [5, 5, 5, 255]]);
    }
  });

  it("wears the first colour, and the second where its pattern lies", () => {
    const half = picture(100, ...Array.from({ length: 10_000 }, (_, n): Pixel => (n % 100 < 50 ? [255, 255, 255, 255] : CLEAR)));
    const crest = composeCrest({ shield: field, pattern: { light: half, gloss: clear }, frame: clear, figure: clear, laurel: null }, DESIGN);
    expect([at(crest, 10, 10), at(crest, 90, 10)]).toEqual([[...CREST_COLOURS.ivory, 255], RUBY]);
  });

  it("ends where its shield ends: a figure and its shadow are cut off there", () => {
    const half = { ...field, light: picture(100, ...Array.from({ length: 10_000 }, (_, n): Pixel => [255, 255, 255, n % 100 < 40 ? 0 : 255])) };
    const crest = composeCrest({ shield: half, pattern: null, frame: clear, figure: all(5, [9, 8, 7, 200]), laurel: null }, DESIGN);
    expect([at(crest, 35, 50)![3], at(crest, 60, 50)![3]]).toEqual([0, 255]);
    expect(at(crest, 60, 50)).not.toEqual(RUBY);
  });

  it("stands smaller in a laurel, and over it", () => {
    const crest = composeCrest({ shield: field, pattern: null, frame: clear, figure: clear, laurel: all(100, [1, 2, 3, 255]) }, { ...DESIGN, frame: "laurel" });
    const { x, y, side } = LAUREL_AT;
    const left = (x - side / 2) * 100;
    expect([at(crest, 0, 0), at(crest, left - 2, y * 100)]).toEqual([[1, 2, 3, 255], [1, 2, 3, 255]]);
    expect([at(crest, x * 100, y * 100), at(crest, left + 1, y * 100)]).toEqual([RUBY, RUBY]);
  });
});

/** Crests are kept for ever, and the page draws them anew: these numbers are those of the crests that were agreed on, and stay. */
describe("the numbers of a crest", () => {
  const woven = (width: number, height: number, seed: number): Picture => ({ width, height, data: Uint8ClampedArray.from({ length: width * height * 4 }, (_, n) => (n * seed + ((n * n) >> 3)) % 256) });
  const row = ({ width, data }: Picture, y: number) => [...data.slice(y * width * 4, (y + 1) * width * 4)];

  it("stay when a picture is made smaller", () => {
    const small = fitted(woven(6, 4, 37), 3);
    expect([small.width, small.height, row(small, 0), row(small, 1)]).toEqual([
      3, 2, [71, 118, 129, 112, 106, 107, 119, 119, 81, 119, 158, 164], [161, 59, 91, 139, 156, 163, 60, 72, 61, 116, 168, 108]
    ]);
  });

  it("stay for a whole crest, alone and in a laurel", () => {
    const layers = {
      shield: { light: woven(16, 16, 37), gloss: woven(16, 16, 5) }, pattern: { light: woven(16, 16, 91), gloss: woven(16, 16, 11) },
      figure: woven(12, 12, 53), frame: woven(16, 16, 29), laurel: null
    };
    const design: CrestDesign = { shield: "kite", pattern: "bend", figure: "owl", ground: "ruby", accent: "ivory", frame: "gold" };
    expect(row(composeCrest(layers, design), 7)).toEqual([
      219, 125, 234, 180, 227, 139, 64, 241, 53, 193, 80, 229, 125, 198, 89, 164, 73, 153, 82, 253, 96, 150, 27, 205, 34, 180, 64, 254, 103, 121, 119, 122,
      116, 155, 68, 229, 50, 182, 69, 250, 109, 201, 121, 201, 200, 162, 57, 196, 200, 128, 178, 188, 195, 95, 238, 162, 41, 184, 93, 252, 183, 85, 219, 155
    ]);
    expect(row(composeCrest({ ...layers, laurel: woven(16, 16, 71) }, { ...design, frame: "laurel" }), 7)).toEqual([
      64, 247, 174, 102, 30, 214, 142, 71, 181, 166, 156, 223, 134, 192, 78, 244, 102, 196, 98, 200, 103, 145, 77, 254, 66, 173, 54, 253, 117, 124, 74, 241,
      122, 131, 69, 246, 92, 170, 91, 250, 163, 163, 80, 250, 162, 124, 122, 250, 112, 167, 122, 254, 133, 132, 170, 164, 208, 149, 90, 32, 230, 172, 114, 57
    ]);
  });
});

describe("the files of a crest", () => {
  const of = (code: string, small?: boolean) => crestFiles(parseCrest(code)!, small);

  it("are its shield, pattern, figure and frame", () => {
    expect(of("1-6-7-4-9-2-v1")).toEqual({
      shield: { light: "T01-heater-light", gloss: "T01-heater-gloss" }, pattern: { light: "T14-bend-light", gloss: "T14-bend-gloss" },
      figure: "T27-wolf", frame: "T46-silver", laurel: null
    });
  });

  it("follow the outline of the shield where it is seen: the frames, and the pattern along the edge", () => {
    expect(of("2-12-1-1-1-1-v1")).toMatchObject({ pattern: { light: "T20-border-round-light" }, frame: "T45-gold-round" });
    expect(of("1-12-1-1-1-1-v1")).toMatchObject({ pattern: { light: "T20-border-light" }, frame: "T45-gold" });
  });

  it("have no pattern for a plain field, and the gold frame in a laurel", () => {
    expect(of("8-1-24-1-1-6-v1")).toMatchObject({ pattern: null, figure: "T44-winged-sword", frame: "T45-gold-banner", laurel: "T50-laurel" });
  });

  it("have small copies", () => {
    expect(of("2-2-1-1-1-6-v1", true)).toEqual({
      shield: { light: "T02-round-light-512", gloss: "T02-round-gloss-512" }, pattern: { light: "T10-per-pale-light-512", gloss: "T10-per-pale-gloss-512" },
      figure: "T21-owl-512", frame: "T45-gold-round-512", laurel: "T50-laurel-512"
    });
  });
});

describe("the code of a crest", () => {
  it("is the design itself, and reads back as it", () => {
    const design: CrestDesign = { shield: "kite", pattern: "cross", figure: "raven", ground: "midnight", accent: "silver", frame: "silver" };
    expect(crestCode(design)).toBe("3-7-12-4-11-2-v1");
    expect(parseCrest("3-7-12-4-11-2-v1")).toEqual(design);
    expect(parseCrest("8-12-24-12-12-6-v1")).toEqual({ shield: "banner", pattern: "border", figure: "winged-sword", ground: "black", accent: "black", frame: "laurel" });
  });

  it("offers 8 shields, 12 patterns, 24 figures, 12 colours twice and 6 frames", () => {
    expect(Object.values(CREST_PARTS).map((choices) => new Set(choices).size)).toEqual([8, 12, 24, 12, 12, 6]);
  });

  const NOBODYS = [
    "", "1", "9-1-1-1-1-1-v1", "1-13-1-1-1-1-v1", "1-1-25-1-1-1-v1", "1-1-1-13-1-1-v1", "1-1-1-1-13-1-v1", "1-1-1-1-1-7-v1", "0-1-1-1-1-1-v1", "1-1-1-1-1-0-v1",
    "01-1-1-1-1-1-v1", "1-1-1-1-1-1-v2", "1-1-1-1-1-1", "1-1-1-1-1-v1", "1-1-1-1-1-1-1-v1", "1-1-1-1-1-1-v1-v1", "1-1-1-1-1-1-v1 ", " 1-1-1-1-1-1-v1", "1-1-1-1-1-1.0-v1", "-1-1-1-1-1-1-v1", "heater-1-1-1-1-1-v1"
  ];

  it("of a design nobody can have, or written in another way, is none", () => {
    for (const code of NOBODYS) expect(parseCrest(code), code).toBeUndefined();
  });

  it("no team is founded with such a crest", () => {
    const wish = (crest: string) => foundTeamSchema.safeParse({ pressId: "abcdef00-0000-4000-8000-000000000001", name: "Night Owls", tag: "OWL", crest }).success;
    expect(NOBODYS.filter(wish)).toEqual([]);
    expect(["3-7-12-4-11-2-v1", "8-12-24-12-12-6-v1", PLAIN_CREST].map(wish)).toEqual([true, true, true]);
  });

  it("of the plainest one is a gold frame on a plain field", () => {
    expect(parseCrest(PLAIN_CREST)).toMatchObject({ pattern: "plain", frame: "gold" });
  });

  it("has another in place of a laurel where there is little room, and is the same for all others", () => {
    expect(smallCrest("2-8-3-7-4-6-v1")).toBe("2-8-3-7-4-1-v1");
    for (const code of ["2-8-3-7-4-1-v1", "2-8-3-7-4-5-v1", "nobody's"]) expect(smallCrest(code)).toBe(code);
  });
});
