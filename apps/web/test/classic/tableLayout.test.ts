import { describe, expect, it } from "vitest";

import { layoutLine } from "../../lib/classic/layoutLine";
import { DESKTOP, PHONE_MIN_TILE, phonePlaces, stackRects, type Rect, type TablePlaces } from "../../lib/classic/tableLayout";
import { fullLine } from "./lines";

/**
 * The table's places on a computer and on phones: nothing overlaps, everything is
 * on the screen, and a full line of all 28 tiles fits the line's box at no less than
 * the smallest tile, however it grew.
 */

const PHONES: readonly [number, number][] = [
  [320, 568],
  [360, 640],
  [375, 667],
  [360, 800],
  [390, 844],
  [412, 915],
  [430, 932],
  [768, 1024]
];

/** The longest "Your turn" pill, at its font: the test's stand-in for the browser's measure. */
const pillWidth = (places: TablePlaces) => (places.leave === null ? 240 : 120 * places.k);

function pill(places: TablePlaces): Rect {
  const w = pillWidth(places);
  const { x, y, h, fromRight } = places.pill;
  return { x: fromRight ? x - w : x, y, w, h };
}

function handRects(places: TablePlaces): Rect[] {
  const { cx, y, tile, gap } = places.hand;
  const x = cx - (7 * tile + 6 * gap) / 2;
  return Array.from({ length: 7 }, (_, i) => ({ x: x + i * (tile + gap), y, w: tile, h: 2 * tile }));
}

const box = (places: TablePlaces): Rect => ({ x: places.line.x0, y: places.line.y0, w: places.line.x1 - places.line.x0, h: places.line.y1 - places.line.y0 });
const optional = (r: Rect | null): Rect[] => (r === null ? [] : [r]);

/** Everything on the table at one moment, named. */
function moment(places: TablePlaces, roundOver: boolean): [string, Rect][] {
  const named: [string, Rect][] = [
    ["me", places.me],
    ["line", box(places)],
    ...optional(places.roundNo).map((r): [string, Rect] => ["roundNo", r]),
    ...optional(places.leave).map((r): [string, Rect] => ["leave", r])
  ];
  for (const seat of [1, 2, 3] as const) {
    const place = places.seats[seat];
    named.push([`profile ${seat}`, place.profile]);
    stackRects(roundOver ? place.open : place.backs, 7).forEach((r, i) => named.push([`stack ${seat}.${i}`, r]));
  }
  if (places.leave !== null) named.push(["panel", { ...places.panel, h: 100 * places.k }]);
  if (roundOver) {
    named.push(["verdict", places.verdict]);
    stackRects(places.myOpen, 7).forEach((r, i) => named.push([`my open ${i}`, r]));
  } else {
    named.push(["pill", pill(places)]);
    handRects(places).forEach((r, i) => named.push([`hand ${i}`, r]));
  }
  return named;
}

function overlaps(named: [string, Rect][]): string[] {
  const found: string[] = [];
  named.forEach(([a, ra], i) =>
    named.slice(i + 1).forEach(([b, rb]) => {
      const w = Math.min(ra.x + ra.w, rb.x + rb.w) - Math.max(ra.x, rb.x);
      const h = Math.min(ra.y + ra.h, rb.y + rb.h) - Math.max(ra.y, rb.y);
      if (w > 0.01 && h > 0.01) found.push(`${a} × ${b}`);
    })
  );
  return found;
}

function offScreen(places: TablePlaces, named: [string, Rect][]): string[] {
  return named
    .filter(([, r]) => r.x < 0 || r.y < 0 || r.x + r.w > places.width + 0.01 || r.y + r.h > places.height + 0.01)
    .map(([name]) => name);
}

const tables: [string, TablePlaces][] = [["computer", DESKTOP], ...PHONES.map(([w, h]): [string, TablePlaces] => [`phone ${w}×${h}`, phonePlaces(w, h)])];

describe("the table's places", () => {
  for (const [name, places] of tables) {
    for (const roundOver of [false, true]) {
      it(`${name}, ${roundOver ? "round over" : "playing"}: nothing overlaps and everything is on the screen`, () => {
        const named = moment(places, roundOver);
        expect(overlaps(named)).toEqual([]);
        expect(offScreen(places, named)).toEqual([]);
      });
    }

    it(`${name}: the emblem sits inside the line's box`, () => {
      const { emblem, line } = places;
      expect(emblem.x).toBeGreaterThanOrEqual(line.x0);
      expect(emblem.y).toBeGreaterThanOrEqual(line.y0);
      expect(emblem.x + emblem.w).toBeLessThanOrEqual(line.x1);
      expect(emblem.y + emblem.h).toBeLessThanOrEqual(line.y1 + 0.01);
    });

    it(`${name}: a full line of 28 tiles fits at no less than the smallest tile, from either end or the middle`, () => {
      const tiles = fullLine();
      for (const first of [0, 13, 27]) {
        const layout = layoutLine(tiles, first, places.line);
        expect(layout.tile).toBeGreaterThanOrEqual(places.line.minTile);
      }
    });
  }

  it("is the prototype's phone table at 390×844", () => {
    const places = phonePlaces(390, 844);
    expect(places.k).toBe(1);
    expect(places.line).toEqual({ x0: 12, y0: 256, x1: 378, y1: 604, maxTile: 32, minTile: PHONE_MIN_TILE });
    expect(places.seats[2].profile).toEqual({ x: 159, y: 136, w: 72, h: 72 });
    expect(places.me).toEqual({ x: 153, y: 718, w: 84, h: 84 });
    expect(places.hand).toEqual({ cx: 195, y: 618, tile: 46, gap: 6 });
  });

  it("is the Domino Poker stage on a computer: the same seats and profiles", () => {
    expect(DESKTOP.seats[1].profile).toEqual({ x: 80, y: 112, w: 144, h: 144 });
    expect(DESKTOP.seats[2].profile).toEqual({ x: 965, y: 119, w: 144, h: 144 });
    expect(DESKTOP.seats[3].profile).toEqual({ x: 1121, y: 824, w: 144, h: 144 });
    expect(DESKTOP.me).toEqual({ x: 240, y: 825, w: 144, h: 144 });
    expect(stackRects(DESKTOP.seats[1].backs, 7)[6]).toEqual({ x: 80, y: 359 + 6 * 88, w: 144, h: 80 });
    expect(stackRects(DESKTOP.seats[2].backs, 3).map((r) => r.x)).toEqual([244 + 4 * 89, 244 + 5 * 89, 244 + 6 * 89]);
    expect(stackRects(DESKTOP.seats[3].backs, 2).map((r) => r.y)).toEqual([120 + 5 * 88, 120 + 6 * 88]);
  });

  it("centres a phone bot's shorter hand under its profile", () => {
    const places = phonePlaces(390, 844);
    const [a, b] = stackRects(places.seats[2].backs, 2);
    expect((a!.x + b!.x + b!.w) / 2).toBeCloseTo(195);
  });

  it("never draws a phone larger than 1.25 of the prototype", () => {
    expect(phonePlaces(768, 1200).k).toBe(1.25);
  });
});
