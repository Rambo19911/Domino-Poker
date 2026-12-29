import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { effectFiles } from "../../lib/audio/effectFiles";
import { coinsOf, placeOfCoin } from "../../lib/effects/strike/coins";
import { crestAt, filledAt, flashAt, leftInPurse, MOMENTS, seenAt, shakeAt } from "../../lib/effects/strike/moments";
import { SHEET, SHEET_PICTURE } from "../../lib/effects/strike/sheet";
import { glideAt, glided, stageOf } from "../../lib/effects/strike/stage";

/** What the scene of a founding promises, asked of its time alone: no graphics card, and no page. */

const { flows, strike, lands, name, end } = MOMENTS;
/** Every hundredth of a second. */
const TIMES = Array.from({ length: end * 100 + 1 }, (_, nth) => nth / 100);
const publicFile = (path: string): string => fileURLToPath(new URL(`../../public${path}`, import.meta.url));

describe("the scene", () => {
  it("strikes, lands and names when its sound does", () => {
    // As they lie in the file: the coins begin, the blow, the crest on the marble, and the tone for the name.
    expect([0, strike, lands, name]).toEqual([0, 1.45, 2.6, 3.05]);
    // The sound rings on for a little when the picture is over.
    expect(end).toBe(4);
    expect(existsSync(publicFile(effectFiles(undefined).teamFounded[0]!))).toBe(true);
  });

  it("finds the purse full before the press and empty before the blow, and never fills it again", () => {
    expect([leftInPurse(0), leftInPurse(strike)]).toEqual([1, 0]);
    TIMES.reduce((before, time) => {
      expect(leftInPurse(time)).toBeLessThanOrEqual(before);
      return leftInPurse(time);
    }, 1);
  });

  it("has every coin out of the purse and in the melt before the outline is full", () => {
    const [purse, kettle] = [{ x: 1700, y: 1020 }, { x: 960, y: 120 }];
    const coins = coinsOf(190);
    expect(coins).toHaveLength(190);
    for (const coin of coins) {
      expect(coin.leaves + coin.lasts, "none is in the air at the blow").toBeLessThan(strike);
      const [from, to] = [placeOfCoin(coin, 0, purse, kettle, 600), placeOfCoin(coin, 1, purse, kettle, 600)];
      expect([from.x, from.y].map(Math.round)).toEqual([purse.x, purse.y]);
      expect([to.x, to.y].map(Math.round)).toEqual([kettle.x, kettle.y]);
    }
    const under = coins.map((coin) => placeOfCoin(coin, 0.5, purse, kettle, 600).near);
    expect([under.some((near) => near > 0), under.some((near) => near < 0)], "they go round the crest").toEqual([true, true]);
  });

  it("begins to pour into an empty outline, and has it full at the blow", () => {
    expect([filledAt(flows), filledAt(strike)]).toEqual([0, 1]);
  });

  it("lets the crest hang until it falls, touch the marble at the landing, and face the player from then on", () => {
    expect(crestAt(lands - 0.15).up).toBeGreaterThan(0.1);
    expect(crestAt(lands - 1e-6).up).toBeCloseTo(0, 3);
    for (const time of TIMES) {
      const { up, turn } = crestAt(time);
      expect(up, `in the marble at ${time}`).toBeGreaterThanOrEqual(0);
      if (time >= lands) expect(Math.cos(turn), `turned away at ${time}`).toBeCloseTo(1, 9);
    }
    // And it was seen from behind on the way.
    expect(Math.min(...TIMES.map((time) => Math.cos(crestAt(time).turn)))).toBeLessThan(-0.9);
  });

  it("jumps from no picture to the next, but at the blow and at the landing", () => {
    const step = 1 / 60;
    for (let time = 0; time < end; time += step) {
      if ([strike, lands].some((blow) => time <= blow && time + step >= blow)) continue;
      const [now, next] = [crestAt(time), crestAt(time + step)];
      expect(Math.abs(now.up - next.up), `up at ${time}`).toBeLessThan(0.06);
      expect(Math.abs(now.turn - next.turn), `turn at ${time}`).toBeLessThan(0.25);
      expect(Math.abs(now.size - next.size), `size at ${time}`).toBeLessThan(0.03);
    }
  });

  it("flashes twice, and not close together", () => {
    const begins = TIMES.filter((time, nth) => nth > 0 && flashAt(time) > 0.1 && flashAt(TIMES[nth - 1]!) <= 0.1);
    expect(begins).toHaveLength(2);
    expect(begins[1]! - begins[0]!).toBeGreaterThan(0.34);
  });

  it("is still at its end: the crest stands as it stands on the page, and nothing lies over it any more", () => {
    expect([seenAt(name), seenAt(end)]).toEqual([1, 0]);
    const { up, turn, lean, size } = crestAt(end);
    for (const [is, wanted] of [[up, 0], [Math.sin(turn), 0], [lean, 0], [size, 1], [flashAt(end), 0], ...shakeAt(end).map((by) => [by, 0])] as const) expect(is).toBeCloseTo(wanted, 2);
    expect(shakeAt(strike + 0.01).some((by) => Math.abs(by) > 5), "the blow is felt").toBe(true);
  });
});

it("cuts its pieces out of the sheet, and none of them beside it", () => {
  const { size, turns, steps, splashes, ...single } = SHEET;
  for (const [x, y, width, height] of [...turns, ...steps, ...splashes, ...Object.values(single)]) {
    expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
    expect(x + width).toBeLessThanOrEqual(size[0]);
    expect(y + height).toBeLessThanOrEqual(size[1]);
  }
  // The size that the picture says of itself, in the head of a WebP with alpha.
  const file = readFileSync(publicFile(SHEET_PICTURE));
  expect([file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1]).toEqual(size);
});

describe("the stage", () => {
  /** The crest's outline goes from a tenth of its picture to 0.97 of it. */
  const metal = { head: 0.1, foot: 0.97 };
  const page = { width: 1_342, height: 744, art: { x: 400, y: 80, side: 500 }, from: { x: 20, y: 80, side: 550 }, hall: { x: -300, y: 0, width: 1_480, height: 832 }, hasWalls: true, purse: { x: 1_170, y: 700 } };
  const stage = stageOf(page, metal);

  it("has the crest where the page has it: in the middle of the marble, and its lowest point on it", () => {
    const { crest, marble, foot, top } = stage;
    // As in teams.css: 0.84 as large, and it stands 0.965 of that width below.
    expect([crest.x, crest.side, foot].map(Math.round)).toEqual([650, 420, 563]);
    expect(top).toBeCloseTo(foot - 0.87 * crest.side, 6);
    expect(marble.x).toBe(crest.x);
    expect(Math.abs(marble.y - foot)).toBeLessThan(marble.high);
  });

  it("begins where the crest stood until now, glides, and stays; and what flies out of the purse still comes from there", () => {
    const at = (time: number) => glided(stage, glideAt(page, time));
    const before = stageOf({ ...page, art: page.from }, metal);
    for (const what of ["x", "y", "side"] as const) expect(at(0).crest[what]).toBeCloseTo(before.crest[what], 6);
    expect(at(0).foot).toBeCloseTo(before.foot, 6);
    expect(at(0).marble.wide).toBeCloseTo(before.marble.wide, 6);
    // The hall is as far from the crest as ever, and as much larger than it.
    const { hall, crest } = at(0);
    expect((crest.x - hall.x) / crest.side).toBeCloseTo((stage.crest.x - stage.hall.x) / stage.crest.side, 6);
    expect(hall.width / crest.side).toBeCloseTo(stage.hall.width / stage.crest.side, 6);
    expect(at(0.25).crest.x).toBeGreaterThan(before.crest.x);
    expect(at(0.25).crest.x).toBeLessThan(stage.crest.x);
    expect([at(0).purse, at(0.25).purse]).toEqual([page.purse, page.purse]);
    // Before the gold flows all of it is in its place.
    for (const time of [flows, strike, end]) expect(at(time)).toBe(stage);
  });

  it("stands still at once where nobody saw it stand elsewhere", () => {
    expect(glided(stage, glideAt({ ...page, from: null }, 0))).toBe(stage);
  });
});
