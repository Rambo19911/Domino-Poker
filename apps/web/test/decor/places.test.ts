import { describe, expect, it } from "vitest";

import { boxIn, CORNERS, dropUnder, PLACES, seenOf, type Box, type Piece, type Place, type PlaceName, type Size } from "../../lib/decor/places";

const NAMES = Object.keys(PLACES) as PlaceName[];

/** Every place in each size it is known to have, with the pieces that are pictures. */
const LAID = NAMES.flatMap((name) => {
  const { region, small, below = 0, pieces }: Place = PLACES[name];
  const sizes = small === undefined ? [region] : [region, small];
  return sizes.map((size) => ({ name, size, below, pictures: pieces.filter(({ kind }) => kind === "object" || kind === "tiles").map((piece) => ({ piece, box: boxIn(region, size, piece) })) }));
});

/** How far a loose tile goes from its place while it floats: 14 px up, and its corners as it turns. */
const FLOAT = 28;

function outside({ x, y, width, height }: Box, [w, h]: Size, spare: number): readonly string[] {
  const past = { left: -x, top: -y, right: x + width - w, bottom: y + height - h };
  return Object.entries(past).flatMap(([side, by]) => (by > -spare + 1 ? [`${Math.round(by + spare)} px past the ${side}`] : []));
}

describe("where the decor stands", () => {
  it.each(LAID)("$name at $size: every object is seen whole", ({ size: [w, h], below, pictures }) => {
    const cut = pictures.flatMap(({ piece, box }) => outside(seenOf(piece, box), [w, h + below], piece.kind === "tiles" ? FLOAT : 0).map((what) => `${piece.kind === "object" ? piece.name : piece.kind}: ${what}`));
    expect(cut).toEqual([]);
  });

  it("has pictures in the places that are to have them", () => {
    const without = NAMES.filter((name) => LAID.every((laid) => laid.name !== name || laid.pictures.length === 0));
    // They are a line, their shelves are full, or they are only light behind something.
    expect(without).toEqual([
      "lobby",
      "boss.architect", "boss.warden", "boss.raider", "bossLine", "pyramidLevel", "pyramidToday", "freeSeat", "dailyTree", "dailyTreeFoot", "dailyTasks",
      "store.tile_back", "store.avatar_frame", "store.medallion", "store.vault_tier", "storePicked", "storePanel"
    ]);
  });
});

describe("what a season puts into the corners of a place", () => {
  it("is in each corner once, and its two sides never meet", () => {
    for (const name of Object.keys(CORNERS) as PlaceName[]) {
      const corners = CORNERS[name]!;
      expect(new Set(corners.map(({ picture, side }) => `${picture} ${side}`)).size, name).toBe(corners.length);
      const low = corners.filter(({ picture }) => picture === "bottom").reduce((sum, { width }) => sum + width, 0);
      expect(low, name).toBeLessThan(PLACES[name].region[0]);
    }
  });

  it("is on every whole screen, and in the Store under each shelf that has an object", () => {
    const shelves = NAMES.filter((name) => name.startsWith("store.") && PLACES[name].pieces.some(({ kind }) => kind === "object"));
    expect(Object.keys(CORNERS).sort()).toEqual(["lobby", "classicList", "cupPath", "bossArena", "pyramidLobby", "mpShell", "waitingRoom", "table", "dailyTreeFoot", ...shelves].sort());
  });
});

describe("a place in a region of another size", () => {
  const box = { x: 1300, y: 500, width: 200, height: 100 };
  const at = (size: Size, anchor: Piece["anchor"]): Box => boxIn([1600, 800], size, { ...box, anchor });

  it("is as drawn in the region it was drawn for", () => {
    expect(at([1600, 800], [1, 0.5])).toEqual(box);
  });

  it("gets smaller by the tighter side and keeps to its anchor", () => {
    // Half as wide: everything is half as large. From the right edge it was 300 px, from the middle 100 px down.
    expect(at([800, 800], [1, 0.5])).toEqual({ x: 650, y: 450, width: 100, height: 50 });
    expect(at([800, 800], [0, 1])).toEqual({ x: 650, y: 650, width: 100, height: 50 });
    expect(at([1600, 200], [0.5, 0])).toEqual({ x: 925, y: 125, width: 50, height: 25 });
  });

  it("never gets larger than it was drawn", () => {
    expect(at([2000, 1000], [0.5, 1])).toEqual({ x: 1500, y: 700, width: 200, height: 100 });
  });
});

describe("an object under goods that end somewhere in its region", () => {
  // The slams' row of tiles: in a region of 918 x 645 it is seen from 525 to 642, 117 px high.
  const slams = PLACES["store.slam_fx"];
  const under = (end: number, size: Size = slams.region) => dropUnder(slams, size, end);

  it("stands where it was drawn while they end 16 px over it", () => {
    expect(under(0)).toBe(0);
    expect(under(509)).toBe(0);
  });

  it("goes down as far as they come nearer, down to the edge of its region", () => {
    expect(under(511)).toBeCloseTo(1.9, 1);
    const sage = PLACES["store.bot_assistant"];
    // Seen 247 px high, and 91 px over the edge.
    expect(dropUnder(sage, sage.region, 300)).toBeGreaterThan(30);
  });

  it("has no room once they leave less than its height and 16 px", () => {
    expect(under(513)).toBeUndefined();
    expect(under(900)).toBeUndefined();
  });

  it("asks for less room where it is smaller itself", () => {
    expect(under(430, [918, 520])).toBeUndefined();
    expect(under(400, [918, 520])).toBe(0);
  });

  it("is not there where a shelf has none", () => {
    const backs = PLACES["store.tile_back"];
    expect(dropUnder(backs, backs.region, 0)).toBeUndefined();
  });
});

describe("what is seen of a piece", () => {
  const box = { x: 100, y: 10, width: 1000, height: 500 };
  const base = { ...box, anchor: [0, 0], opacity: 1, full: 1 } as const;
  const rounded = (piece: Piece): readonly number[] => {
    const { x, y, width, height } = seenOf(piece, box);
    return [x, y, width, height].map(Math.round);
  };

  it("is its picture without the clear rims, mirrored with it", () => {
    expect(rounded({ ...base, kind: "object", name: "chain" })).toEqual([109, 197, 836, 120]);
    expect(rounded({ ...base, kind: "object", name: "chain", flip: true })).toEqual([255, 197, 836, 120]);
  });

  it("is all of it where there is no picture", () => {
    expect(seenOf({ ...base, kind: "glow", colour: "deep" }, box)).toEqual(box);
  });

  it("can not be of a colour the game does not have", () => {
    // @ts-expect-error a colour is one of six words
    const piece: Piece = { ...base, kind: "glow", colour: "#ff0000" };
    expect(piece.kind).toBe("glow");
  });
});
