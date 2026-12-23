import { describe, expect, it } from "vitest";

import { layoutLine } from "../../lib/classic/layoutLine";
import { DESKTOP, heldRects, PHONE_MIN_TILE, phonePlaces, stackRects, type Rect, type TablePlaces } from "../../lib/classic/tableLayout";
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
  // The side panel at its tallest: down to the lowest edge the layout lets it reach.
  named.push(["panel", { x: places.panel.x, y: places.panel.y, w: places.panel.w, h: places.panel.bottom - places.panel.y }]);
  if (roundOver) {
    named.push(["verdict", places.verdict]);
    stackRects(places.myOpen, 7).forEach((r, i) => named.push([`my open ${i}`, r]));
  } else {
    named.push(["pill", pill(places)]);
    handRects(places).forEach((r, i) => named.push([`hand ${i}`, r]));
  }
  // A first-game hint at the most it may take: beside the hand while a round is played, beside its result after.
  named.push(["hint", roundOver ? places.hint.result : places.hint.play]);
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

    it(`${name}: the side panel has a lowest edge, with room for what it always shows`, () => {
      // A phone's panel is its four rows of points (100 at the prototype's size) inside its border.
      const least = places.leave === null ? 0 : 100 * places.k + 2;
      expect(places.panel.bottom - places.panel.y).toBeGreaterThan(least);
    });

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

  /** The most that Lightning can open of one hand: each of the others has one charge in a match. */
  const MOST_OPEN = 3;
  for (const [name, places] of tables) {
    it(`${name}: tiles that Lightning opened lie clear of each other, of the line and of everything beside them, however many are left`, () => {
      const rest = moment(places, false).filter(([each]) => !each.startsWith("stack"));
      for (let count = 1; count <= 7; count++) {
        for (let open = 0; open <= Math.min(count, MOST_OPEN); open++) {
          const held = ([1, 2, 3] as const).flatMap((seat) => {
            const at = heldRects(places, seat, count, open);
            expect([at.open.length, at.backs.length]).toEqual([open, count - open]);
            return [...at.open, ...at.backs].map((r, i): [string, Rect] => [`held ${seat}.${i}`, r]);
          });
          expect(overlaps([...rest, ...held]), `${open} of ${count}`).toEqual([]);
          expect(offScreen(places, held)).toEqual([]);
        }
      }
    });
  }

  it("puts a computer's open tiles first from the avatar, in the places of the row, and leaves the others where they lay", () => {
    const { open: left, backs } = heldRects(DESKTOP, 1, 5, 2);
    expect(left).toEqual([{ x: 80, y: 363, w: 144, h: 72 }, { x: 80, y: 451, w: 144, h: 72 }]);
    expect(backs).toEqual(stackRects(DESKTOP.seats[1].backs, 5).slice(2));
    expect(heldRects(DESKTOP, 2, 5, 2).open.map((r) => r.x)).toEqual([782, 693]);
    expect(heldRects(DESKTOP, 2, 5, 2).backs).toEqual(stackRects(DESKTOP.seats[2].backs, 5).slice(0, 3));
    expect(heldRects(DESKTOP, 3, 5, 2).open.map((r) => r.y)).toEqual([652, 564]);
    // A watcher's bottom hand: beside the avatar on its left, of the size of the tiles there.
    expect(heldRects(DESKTOP, 0, 7, 1).open).toEqual([{ x: DESKTOP.hand.cx - 310, y: 824, w: 80, h: 160 }]);
  });

  it("makes a phone's open tiles 22×40, in a row that stays under the avatar's middle", () => {
    const { open, backs } = heldRects(phonePlaces(390, 844), 2, 7, 2);
    expect(open.map(({ w, h, y }) => [w, h, y])).toEqual([[22, 40, 215], [22, 40, 215]]);
    expect((open[0]!.x + backs.at(-1)!.x + backs.at(-1)!.w) / 2).toBeCloseTo(195);
    expect(backs[0]!.x - open[1]!.x).toBeCloseTo(24);
  });

  for (const [name, places] of tables) {
    it(`${name}: a first-game hint has room for its words in both its places`, () => {
      // A computer's hint is two lines beside its button; a phone's is a narrow column beside the player's seat.
      const least = places.leave === null ? { w: 600, h: 60 } : { w: 120, h: 80 };
      for (const place of [places.hint.play, places.hint.result]) {
        expect(place.w).toBeGreaterThanOrEqual(least.w);
        expect(place.h).toBeGreaterThanOrEqual(least.h);
      }
    });
  }

  it("puts a phone's hint beside the player's seat: right of it while the round is played, left of it beside the result, where the opened tiles are not", () => {
    const places = phonePlaces(390, 844);
    expect(places.hint.play.x).toBeGreaterThan(places.me.x + places.me.w);
    expect(places.hint.result.x + places.hint.result.w).toBeLessThan(places.me.x);
    expect(places.hint.play.y).toBeGreaterThan(places.hand.y + 2 * places.hand.tile);
  });

  it("keeps a phone's hint a column on a wide upright window too: no wider than about half the table drawn in it", () => {
    // A window wider than the table's shape: the table is drawn to its height, with room at its sides.
    const places = phonePlaces(600, 800);
    expect(places.hint.play.w).toBeCloseTo(200 * places.k, 6);
    expect(places.hint.play.x + places.hint.play.w).toBeLessThan(600);
  });

  it("puts a computer's hint under the hand, in the middle of it", () => {
    const { play, result } = DESKTOP.hint;
    expect(result).toEqual(play);
    expect(play.x + play.w / 2).toBeCloseTo(DESKTOP.hand.cx, 5);
    expect(play.y).toBeGreaterThan(DESKTOP.hand.y + 2 * DESKTOP.hand.tile);
  });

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

  // Pins every place at a phone whose height sets the scale and one whose width does,
  // with the bots' tiles, both open hands and the stacks as they are drawn.
  const drawn = (width: number, height: number) => {
    const places = phonePlaces(width, height);
    const r = (n: number) => Math.round(n * 100) / 100;
    const all = (value: unknown): unknown =>
      typeof value === "number" ? r(value) : Array.isArray(value) ? value.map(all) : value !== null && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([key, v]) => [key, all(v)])) : value;
    return all({ ...places, backs3: stackRects(places.seats[3].backs, 7), open1: stackRects(places.seats[1].open, 2), mine: stackRects(places.myOpen, 3) });
  };

  it("scales the prototype's phone table by its height on a short phone (320×568)", () => {
    expect(drawn(320, 568)).toMatchInlineSnapshot(`
      {
        "backs3": [
          {
            "h": 11.44,
            "w": 6.06,
            "x": 240.15,
            "y": 144.69,
          },
          {
            "h": 11.44,
            "w": 6.06,
            "x": 247.55,
            "y": 144.69,
          },
          {
            "h": 11.44,
            "w": 6.06,
            "x": 254.96,
            "y": 144.69,
          },
          {
            "h": 11.44,
            "w": 6.06,
            "x": 262.36,
            "y": 144.69,
          },
          {
            "h": 11.44,
            "w": 6.06,
            "x": 269.76,
            "y": 144.69,
          },
          {
            "h": 11.44,
            "w": 6.06,
            "x": 277.16,
            "y": 144.69,
          },
          {
            "h": 11.44,
            "w": 6.06,
            "x": 284.57,
            "y": 144.69,
          },
        ],
        "emblem": {
          "h": 168.25,
          "w": 168.25,
          "x": 75.88,
          "y": 205.26,
        },
        "hand": {
          "cx": 160,
          "gap": 4.04,
          "tile": 30.96,
          "y": 415.91,
        },
        "height": 568,
        "hint": {
          "play": {
            "h": 84.8,
            "w": 123.66,
            "x": 192.3,
            "y": 480.51,
          },
          "result": {
            "h": 84.8,
            "w": 123.66,
            "x": 4.04,
            "y": 480.51,
          },
        },
        "k": 0.67,
        "leave": {
          "h": 29.61,
          "w": 29.61,
          "x": 280.97,
          "y": 9.42,
        },
        "line": {
          "maxTile": 21.54,
          "minTile": 12,
          "x0": 8.08,
          "x1": 311.92,
          "y0": 172.28,
          "y1": 406.48,
        },
        "me": {
          "h": 56.53,
          "w": 56.53,
          "x": 131.73,
          "y": 483.2,
        },
        "mine": [
          {
            "h": 20.19,
            "w": 10.09,
            "x": 195,
            "y": 501.37,
          },
          {
            "h": 20.19,
            "w": 10.09,
            "x": 206.44,
            "y": 501.37,
          },
          {
            "h": 20.19,
            "w": 10.09,
            "x": 217.88,
            "y": 501.37,
          },
        ],
        "myOpen": {
          "align": "start",
          "dx": 11.44,
          "dy": 0,
          "first": {
            "h": 20.19,
            "w": 10.09,
            "x": 195,
            "y": 501.37,
          },
          "lying": false,
        },
        "open1": [
          {
            "h": 20.19,
            "w": 10.09,
            "x": 43.84,
            "y": 144.69,
          },
          {
            "h": 20.19,
            "w": 10.09,
            "x": 55.29,
            "y": 144.69,
          },
        ],
        "panel": {
          "bottom": 86.14,
          "w": 231.84,
          "x": 45.09,
          "y": 12.79,
        },
        "pill": {
          "fromRight": true,
          "h": 18.84,
          "x": 123.66,
          "y": 502.05,
        },
        "roundNo": {
          "h": 33.65,
          "w": 33.65,
          "x": 8.08,
          "y": 22.88,
        },
        "seats": {
          "1": {
            "backs": {
              "align": "centre",
              "dx": 7.4,
              "dy": 0,
              "first": {
                "h": 11.44,
                "w": 6.06,
                "x": 29.38,
                "y": 144.69,
              },
              "lying": false,
            },
            "open": {
              "align": "centre",
              "dx": 11.44,
              "dy": 0,
              "first": {
                "h": 20.19,
                "w": 10.09,
                "x": 15.24,
                "y": 144.69,
              },
              "lying": false,
            },
            "profile": {
              "h": 48.45,
              "w": 48.45,
              "x": 30.38,
              "y": 91.53,
            },
          },
          "2": {
            "backs": {
              "align": "centre",
              "dx": 7.4,
              "dy": 0,
              "first": {
                "h": 11.44,
                "w": 6.06,
                "x": 134.76,
                "y": 144.69,
              },
              "lying": false,
            },
            "open": {
              "align": "centre",
              "dx": 11.44,
              "dy": 0,
              "first": {
                "h": 20.19,
                "w": 10.09,
                "x": 120.63,
                "y": 144.69,
              },
              "lying": false,
            },
            "profile": {
              "h": 48.45,
              "w": 48.45,
              "x": 135.77,
              "y": 91.53,
            },
          },
          "3": {
            "backs": {
              "align": "centre",
              "dx": 7.4,
              "dy": 0,
              "first": {
                "h": 11.44,
                "w": 6.06,
                "x": 240.15,
                "y": 144.69,
              },
              "lying": false,
            },
            "open": {
              "align": "centre",
              "dx": 11.44,
              "dy": 0,
              "first": {
                "h": 20.19,
                "w": 10.09,
                "x": 226.02,
                "y": 144.69,
              },
              "lying": false,
            },
            "profile": {
              "h": 48.45,
              "w": 48.45,
              "x": 241.16,
              "y": 91.53,
            },
          },
        },
        "verdict": {
          "h": 61.91,
          "w": 303.85,
          "x": 8.08,
          "y": 415.91,
        },
        "width": 320,
      }
    `);
  });

  it("scales the prototype's phone table by its width on a narrow phone (360×800)", () => {
    expect(drawn(360, 800)).toMatchInlineSnapshot(`
      {
        "backs3": [
          {
            "h": 15.69,
            "w": 8.31,
            "x": 258.37,
            "y": 198.46,
          },
          {
            "h": 15.69,
            "w": 8.31,
            "x": 268.52,
            "y": 198.46,
          },
          {
            "h": 15.69,
            "w": 8.31,
            "x": 278.68,
            "y": 198.46,
          },
          {
            "h": 15.69,
            "w": 8.31,
            "x": 288.83,
            "y": 198.46,
          },
          {
            "h": 15.69,
            "w": 8.31,
            "x": 298.98,
            "y": 198.46,
          },
          {
            "h": 15.69,
            "w": 8.31,
            "x": 309.14,
            "y": 198.46,
          },
          {
            "h": 15.69,
            "w": 8.31,
            "x": 319.29,
            "y": 198.46,
          },
        ],
        "emblem": {
          "h": 230.77,
          "w": 230.77,
          "x": 64.62,
          "y": 292,
        },
        "hand": {
          "cx": 180,
          "gap": 5.54,
          "tile": 42.46,
          "y": 591.38,
        },
        "height": 800,
        "hint": {
          "play": {
            "h": 116.31,
            "w": 130.15,
            "x": 224.31,
            "y": 680,
          },
          "result": {
            "h": 116.31,
            "w": 130.15,
            "x": 5.54,
            "y": 680,
          },
        },
        "k": 0.92,
        "leave": {
          "h": 40.62,
          "w": 40.62,
          "x": 306.46,
          "y": 12.92,
        },
        "line": {
          "maxTile": 29.54,
          "minTile": 12,
          "x0": 11.08,
          "x1": 348.92,
          "y0": 236.31,
          "y1": 578.46,
        },
        "me": {
          "h": 77.54,
          "w": 77.54,
          "x": 141.23,
          "y": 683.69,
        },
        "mine": [
          {
            "h": 27.69,
            "w": 13.85,
            "x": 228,
            "y": 708.62,
          },
          {
            "h": 27.69,
            "w": 13.85,
            "x": 243.69,
            "y": 708.62,
          },
          {
            "h": 27.69,
            "w": 13.85,
            "x": 259.38,
            "y": 708.62,
          },
        ],
        "myOpen": {
          "align": "start",
          "dx": 15.69,
          "dy": 0,
          "first": {
            "h": 27.69,
            "w": 13.85,
            "x": 228,
            "y": 708.62,
          },
          "lying": false,
        },
        "open1": [
          {
            "h": 27.69,
            "w": 13.85,
            "x": 52.25,
            "y": 198.46,
          },
          {
            "h": 27.69,
            "w": 13.85,
            "x": 67.94,
            "y": 198.46,
          },
        ],
        "panel": {
          "bottom": 118.15,
          "w": 239.08,
          "x": 61.85,
          "y": 17.54,
        },
        "pill": {
          "fromRight": true,
          "h": 25.85,
          "x": 130.15,
          "y": 709.54,
        },
        "roundNo": {
          "h": 46.15,
          "w": 46.15,
          "x": 11.08,
          "y": 31.38,
        },
        "seats": {
          "1": {
            "backs": {
              "align": "centre",
              "dx": 10.15,
              "dy": 0,
              "first": {
                "h": 15.69,
                "w": 8.31,
                "x": 32.4,
                "y": 198.46,
              },
              "lying": false,
            },
            "open": {
              "align": "centre",
              "dx": 15.69,
              "dy": 0,
              "first": {
                "h": 27.69,
                "w": 13.85,
                "x": 13.02,
                "y": 198.46,
              },
              "lying": false,
            },
            "profile": {
              "h": 66.46,
              "w": 66.46,
              "x": 33.78,
              "y": 125.54,
            },
          },
          "2": {
            "backs": {
              "align": "centre",
              "dx": 10.15,
              "dy": 0,
              "first": {
                "h": 15.69,
                "w": 8.31,
                "x": 145.38,
                "y": 198.46,
              },
              "lying": false,
            },
            "open": {
              "align": "centre",
              "dx": 15.69,
              "dy": 0,
              "first": {
                "h": 27.69,
                "w": 13.85,
                "x": 126,
                "y": 198.46,
              },
              "lying": false,
            },
            "profile": {
              "h": 66.46,
              "w": 66.46,
              "x": 146.77,
              "y": 125.54,
            },
          },
          "3": {
            "backs": {
              "align": "centre",
              "dx": 10.15,
              "dy": 0,
              "first": {
                "h": 15.69,
                "w": 8.31,
                "x": 258.37,
                "y": 198.46,
              },
              "lying": false,
            },
            "open": {
              "align": "centre",
              "dx": 15.69,
              "dy": 0,
              "first": {
                "h": 27.69,
                "w": 13.85,
                "x": 238.98,
                "y": 198.46,
              },
              "lying": false,
            },
            "profile": {
              "h": 66.46,
              "w": 66.46,
              "x": 259.75,
              "y": 125.54,
            },
          },
        },
        "verdict": {
          "h": 84.92,
          "w": 337.85,
          "x": 11.08,
          "y": 591.38,
        },
        "width": 360,
      }
    `);
  });

  it("keeps the bots' seats the prototype's distance apart on a tablet held upright (768×1024)", () => {
    const places = phonePlaces(768, 1024);
    expect(places.seats[3].profile.x - places.seats[2].profile.x).toBeCloseTo(190 * places.k);
    expect(places.seats[2].profile.x - places.seats[1].profile.x).toBeCloseTo(190 * places.k);
  });

  it("never draws a phone larger than 1.25 of the prototype", () => {
    expect(phonePlaces(768, 1200).k).toBe(1.25);
  });
});
