import { describe, expect, it } from "vitest";

import { dressOf, dye, type Look, type Rgb } from "../../lib/parcels/colours";
import { PARCEL_KINDS } from "../../lib/parcels/parcelKind";

const LOBBY: Look = { bright: [94, 255, 216], deep: [12, 90, 73] };
const BUBBLES: Look = { bright: [201, 139, 212], deep: [46, 29, 49] };
const whole = (color: Rgb): readonly number[] => color.map(Math.round);

/** One pixel of grey relief in this zone, as it is dyed. */
function pixel(grey: number, zone: Rgb, dress = dressOf("club", LOBBY), alpha = 255): readonly number[] {
  const relief = Uint8ClampedArray.of(grey, grey, grey, alpha);
  dye(relief, Uint8ClampedArray.of(...zone, 255), dress);
  return [...relief];
}
const COVER: Rgb = [255, 0, 0];
const RIBBON: Rgb = [0, 255, 0];
const METAL: Rgb = [0, 0, 255];
const STONE: Rgb = [0, 0, 0];

describe("what a wrapping wears", () => {
  it("is made of the look's two colours, the deeper the greater it is", () => {
    const dresses = PARCEL_KINDS.map((kind) => dressOf(kind, LOBBY));
    expect(dresses.map(({ cover }) => whole(cover))).toEqual([[194, 255, 240], [20, 107, 87], [53, 173, 145], [73, 212, 179]]);
    expect(dresses.map(({ ribbon }) => whole(ribbon))).toEqual([[57, 181, 152], [94, 255, 216], [94, 255, 216], [94, 255, 216]]);
    expect(dresses.map(({ stone }) => whole(stone[1]))).toEqual([[94, 255, 216], [94, 255, 216], [110, 255, 220], [142, 255, 228]]);
  });

  it("has gold metal in every look", () => {
    for (const kind of PARCEL_KINDS) expect(dressOf(kind, LOBBY).metal).toEqual(dressOf(kind, BUBBLES).metal);
    expect(pixel(0, METAL, dressOf("egg", BUBBLES))).toEqual([38, 17, 3, 255]);
    expect(pixel(255, METAL, dressOf("egg", BUBBLES))).toEqual([255, 240, 196, 255]);
    const [red, green, blue] = pixel(128, METAL, dressOf("egg", BUBBLES));
    expect(red! > green! && green! > blue!).toBe(true);
  });
});

describe("dyeing the relief", () => {
  it("makes middle grey the colour itself, black dark and white light", () => {
    const { cover, ribbon, stone } = dressOf("club", LOBBY);
    for (const [zone, color] of [[COVER, cover], [RIBBON, ribbon], [STONE, stone[1]]] as const) {
      pixel(128, zone).slice(0, 3).forEach((value, nth) => expect(Math.abs(value - color[nth]!)).toBeLessThanOrEqual(2));
    }
    expect([pixel(0, COVER), pixel(255, COVER)]).toEqual([[0, 0, 0, 255], [255, 255, 255, 255]]);
    expect(pixel(0, STONE)).toEqual([...whole(stone[0]), 255]);
  });

  it("goes softly from one zone into the next", () => {
    const [cover, metal, edge] = [pixel(100, COVER), pixel(100, METAL), pixel(100, [153, 0, 102])];
    edge.slice(0, 3).forEach((value, nth) => expect(Math.abs(value - (0.6 * cover[nth]! + 0.4 * metal[nth]!))).toBeLessThanOrEqual(1));
  });

  it("leaves the clear ground clear, and a soft edge as soft", () => {
    expect(pixel(77, COVER, undefined, 0)).toEqual([77, 77, 77, 0]);
    expect(pixel(77, COVER, undefined, 90)[3]).toBe(90);
  });
});
