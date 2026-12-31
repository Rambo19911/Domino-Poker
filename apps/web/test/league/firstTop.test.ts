import { NO_FACTS, parcelThing, REWARDS } from "@domino-poker/shared";
import { describe, expect, it } from "vitest";

import { flashAt, framesOf, lookAt, medalAt, MOMENTS, placesIn, shakeAt, trophyAt } from "../../lib/league/firstTop/moments";
import { piecesAt } from "../../lib/league/firstTop/pieces";
import { TOP_GIFTS } from "../../lib/league/topGifts";

/** Where everything is in the scene of the first time on the highest level, at each moment and in each window. */

const WINDOWS = [[1366, 768], [1920, 1080], [390, 844]] as const;
const STEP = 0.005;
const moments = Array.from({ length: MOMENTS.end / STEP + 1 }, (_, nth) => nth * STEP);

it("has its blows where the sound has them", () => {
  // Of `league_top.mp3`, whose 4.3 s end in the quiet of the last words.
  expect([MOMENTS.strike, MOMENTS.lands, MOMENTS.title, MOMENTS.emblem, MOMENTS.end]).toEqual([0.9, 2.05, 2.75, 3, 5]);
});

describe.each(WINDOWS)("in a window of %i x %i", (wide, high) => {
  const at = placesIn(wide, high);

  it("the medal is struck whole inside it, and ends in its cradle beside the trophy", () => {
    const [struck, ends] = [medalAt(MOMENTS.strike, at), medalAt(MOMENTS.end, at)];
    const half = (at.medal * struck.size) / 2;
    expect(struck.size).toBeGreaterThan(1.1);
    expect(Math.min(struck.x - half, struck.y - half, wide - struck.x - half)).toBeGreaterThanOrEqual(0);
    expect(ends.size).toBe(1);
    expect([ends.x, ends.y]).toEqual([expect.closeTo(at.lies.x, 1), expect.closeTo(at.lies.y, 1)]);
    expect(ends.x + at.medal / 2, "it does not cover the trophy").toBeLessThan(at.trophy.x - at.trophy.side * 0.3);
  });

  it("the stand and the trophy are inside it, with room for the words", () => {
    expect(at.stand.x).toBeGreaterThanOrEqual(0);
    expect(at.trophy.y - at.trophy.side).toBeGreaterThan(0);
    expect(at.stand.y + at.stand.high).toBeLessThan(high * 0.86);
  });

  it("is shaken by the two blows, and no edge of it is ever bare", () => {
    let most = 0;
    for (const time of moments) {
      const { x, y, size } = shakeAt(time, at);
      most = Math.max(most, Math.abs(x), Math.abs(y));
      expect((wide * (size - 1)) / 2 + 1e-6, `${time}`).toBeGreaterThanOrEqual(Math.abs(x));
      expect((high * (size - 1)) / 2 + 1e-6, `${time}`).toBeGreaterThanOrEqual(Math.abs(y));
    }
    expect(most / at.medal).toBeGreaterThan(0.012);
    expect(shakeAt(MOMENTS.strike - 0.1, at).size).toBe(1);
    expect(shakeAt(MOMENTS.end, at).size).toBeCloseTo(1, 6);
  });

  it("nothing flies in the first moment or after the last one", () => {
    const count = (time: number): number => [...piecesAt(time, at)].length;
    expect(count(MOMENTS.strike + 0.1)).toBeGreaterThan(60);
    expect(count(MOMENTS.end)).toBe(0);
    for (const piece of [0.5, 1, 2.2, 4].flatMap((time) => [...piecesAt(time, at)])) {
      expect(Object.values(piece).flat().every(Number.isFinite)).toBe(true);
      expect(piece.seen).toBeLessThanOrEqual(1);
    }
  });
});

it("the gold flows in to the medal, and is thrown out of it", () => {
  const at = placesIn(1366, 768);
  const away = (time: number): number => {
    const far = [...piecesAt(time, at)].filter(({ large }) => large > at.medal * 0.07).map(({ x, y }) => Math.hypot(x - at.struck.x, y - at.struck.y));
    return far.reduce((sum, one) => sum + one, 0) / far.length;
  };
  expect(away(0.78)).toBeLessThan(away(0.5));
  expect(away(1.3)).toBeGreaterThan(away(1));
});

it("nothing falls through the marble", () => {
  const at = placesIn(1366, 768);
  let most = -Infinity;
  // The dust of the first blow, which falls past the stand, is gone by then.
  for (let time = 2.45; time < 3.1; time += 0.01) for (const { large, y } of piecesAt(time, at)) if (large < at.medal * 0.04) most = Math.max(most, y);
  expect(most).toBeGreaterThan(at.trophy.y - at.medal);
  expect(most).toBeLessThanOrEqual(at.trophy.y + at.medal * 0.1);
});

it("the trophy lands with the second blow, and then stands still", () => {
  expect(trophyAt(MOMENTS.lands - 0.4).seen).toBe(0);
  expect(trophyAt(MOMENTS.lands - 0.02).up).toBeGreaterThan(0);
  for (const time of [MOMENTS.lands, MOMENTS.end]) expect(trophyAt(time).up).toBeCloseTo(0, 6);
});

it("flashes twice and no more: many flashes in a row can harm", () => {
  const rises = moments.filter((time) => flashAt(time) > flashAt(time - STEP) + 0.1);
  expect(rises.map((time) => time.toFixed(1))).toEqual(["0.9", "2.0"]);
});

it("the title comes with its moment and the emblem with the next, and both are whole at the end", () => {
  const at = placesIn(1366, 768);
  const seen = (time: number) => (["title", "emblem"] as const).map((name) => lookAt(name, time, at, true).opacity);
  expect(seen(MOMENTS.title)).toEqual([0, 0]);
  expect(seen(MOMENTS.emblem)[0]).toBeGreaterThan(0.9);
  expect(seen(MOMENTS.emblem)[1]).toBe(0);
  expect(seen(MOMENTS.end)).toEqual([1, 1]);
});

describe("what the browser is given to move by itself", () => {
  const at = placesIn(1920, 1080);
  const numbers = (transform: string): number[] => transform.match(/-?\d+(?:\.\d+)?(?=px|\)|deg)/gu)!.map(Number);

  it.each(["shaken", "stand", "medal", "trophy", "title", "emblem"] as const)("is the whole way of the %s, right at every moment between two poses too", (name) => {
    const frames = framesOf(name, at, true);
    expect([frames[0]!.offset, frames.at(-1)!.offset]).toEqual([0, 1]);
    for (let time = 0.004; time < MOMENTS.end; time += 0.013) {
      const next = frames.findIndex(({ offset }) => offset * MOMENTS.end >= time);
      const [one, other] = [frames[next - 1]!, frames[next]!];
      const way = (time / MOMENTS.end - one.offset) / (other.offset - one.offset);
      const between = numbers(one.transform).map((from, nth) => from + (numbers(other.transform)[nth]! - from) * way);
      // The first picture of a blow is one step of 1/120 s long.
      if ([MOMENTS.strike, MOMENTS.lands].some((blow) => time > blow - 0.009 && time < blow + 0.001)) continue;
      numbers(lookAt(name, time, at, true).transform).forEach((right, nth) => expect(Math.abs(between[nth]! - right), `${name} at ${time.toFixed(3)}`).toBeLessThan(1.5));
    }
  });

  it("is only as much as moves", () => {
    expect(framesOf("title", at, true).length).toBeLessThan(45);
  });

  it("has the medal of the film and the still one as large as each other", () => {
    const [film, still] = [true, false].map((isFilm) => numbers(lookAt("medal", MOMENTS.end, at, isFilm).transform));
    expect(film![2]).toBeCloseTo(still![2]!, 5);
    // The picture of the film is larger, and so is the clear ground round its medal.
    expect(still![0]! - film![0]!).toBeCloseTo(at.medal * (1 / 0.7622 - 1 / 0.975) * 0.5, 0);
  });
});

it("hands over all that the highest level earns, and nothing else", () => {
  const facts = { ...NO_FACTS, leagueBest: 10 };
  const earned = REWARDS.filter(({ earned }) => earned([], facts, []) && !earned([], NO_FACTS, [])).map(({ id }) => id);
  expect([TOP_GIFTS.title.id, TOP_GIFTS.emblem.id].sort()).toEqual(earned.sort());
  expect(TOP_GIFTS.trophy).toEqual(parcelThing("trophy.league-champion"));
});
