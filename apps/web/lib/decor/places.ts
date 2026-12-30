/**
 * Decor: what stands behind a screen's content, so that an empty list is not an empty screen. Here is
 * what stands where, how large and how strong; how it is drawn is `components/decor/Decor.tsx`.
 *
 * A place is the part of a screen its decor lies in, and its numbers are pixels in a region of the size
 * `region`. In a region of another size `boxIn` lays the pieces out.
 */
import type { SceneLook } from "../theme";

export type Size = readonly [width: number, height: number];

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** What a piece is lit with. All of them follow the screen's theme but the last two: a boss's blue and a warm white. */
export type Colour = "primary" | "deep" | "gold" | "danger" | "guard" | "pale";

/** The start, the middle or the end of a side. */
type Edge = 0 | 0.5 | 1;

interface Standing extends Box {
  /** The point of the region it keeps its distance from. */
  readonly anchor: readonly [Edge, Edge];
  /** How strong it is while the list in front of it is empty, and once there is something in it. */
  readonly opacity: number;
  readonly full: number;
}

/** Rays round the middle of their box, from one angle to another: 0 is right, -90 is up. */
export interface Rays {
  readonly kind: "rays";
  readonly colour: Colour;
  readonly from: number;
  readonly to: number;
  readonly count: number;
  /** Where they begin, as a part of their length. */
  readonly inner: number;
  /** Thin arcs round the beginning; for rays that go half round. */
  readonly arcs: 0 | 3;
}

export type Piece = Standing &
  (
    | { readonly kind: "object"; readonly name: ObjectName; readonly flip?: true; readonly tint?: "danger" }
    /** A row of loose tiles, one over another. */
    | { readonly kind: "tiles"; readonly flip?: true }
    | Rays
    /** Each has four points and twinkles by itself: where its middle is in the piece, and how far its points reach. */
    | { readonly kind: "sparks"; readonly at: readonly (readonly [x: number, y: number, reach: number])[] }
    | { readonly kind: "glow" | "beam"; readonly colour: Colour }
    | { readonly kind: "line" | "arch" | "ghostTree" }
  );

export interface Place {
  /** The region in a window of 1920 x 910. */
  readonly region: Size;
  /** The region in a window of 1366 x 768, if the decor is there. */
  readonly small?: Size;
  /** The windows with room for it, as a media query. */
  readonly from: string;
  /** The corners of the region that carry the lines of a frame. */
  readonly corners?: string;
  /** How far under the region the screen leaves room, for a foot that stands a little lower. */
  readonly below?: number;
  readonly pieces: readonly Piece[];
}

type Sides = readonly [left: number, top: number, right: number, bottom: number];

/**
 * The pictures, `<name>.avif`: height by width, and the part of each that is seen. The rest is a clear rim,
 * so a box may reach out of its region while nothing that is seen does.
 */
export const OBJECTS = {
  table: { ratio: 0.5625, seen: [0.07, 0.144, 0.93, 0.856] },
  chain: { ratio: 0.5625, seen: [0.009, 0.373, 0.845, 0.612] },
  cup: { ratio: 0.5625, seen: [0.048, 0.241, 0.952, 0.757] },
  fan: { ratio: 0.5625, seen: [0.07, 0.121, 0.929, 0.88] },
  coins: { ratio: 0.5625, seen: [0.066, 0.359, 0.964, 0.641] },
  lock: { ratio: 0.5625, seen: [0.099, 0.071, 0.9, 0.926] },
  monolith: { ratio: 1.3328, seen: [0.13, 0.069, 0.869, 0.918] },
  plinth: { ratio: 0.5625, seen: [0.071, 0.084, 0.929, 0.914] },
  chair: { ratio: 0.5625, seen: [0.244, 0.087, 0.755, 0.942] },
  envelope: { ratio: 0.5625, seen: [0.295, 0.058, 0.705, 0.954] },
  stand: { ratio: 0.5625, seen: [0.056, 0.197, 0.944, 0.837] }
} as const satisfies Record<string, { readonly ratio: number; readonly seen: Sides }>;

export type ObjectName = keyof typeof OBJECTS;

/** The loose tiles of a row, `drift-<n>.avif`: left, top and size, in widths of the row. */
export const TILES = [
  [0.05, 0.3071, 0.6905],
  [0.4363, 0.8779, 0.3418],
  [0.1112, 1.1327, 0.618],
  [0.4685, 1.547, 0.3107],
  [0.3201, 1.8368, 0.5455]
] as const;

/** The row as a whole, like one of the objects. */
export const ROW = { ratio: 1016 / 420, seen: [0.199, 0.131, 0.772, 0.981] } as const;

const WIDE = "(min-width: 1101px) and (min-height: 601px)";
const TALL = "(min-width: 1101px) and (min-height: 681px)";
/** A table is drawn 16:9: only a window wider than that has something beside it. */
const BESIDE_TABLE = "(min-aspect-ratio: 21/10) and (min-height: 601px)";

const behindPortrait = (colour: Colour, strength: number) =>
  ({ region: [460, 270], from: TALL, pieces: [{ kind: "glow", colour, x: 0, y: 0, width: 460, height: 270, opacity: strength, full: strength, anchor: [0.5, 0.5] }] }) as const;

export const PLACES = {
  // The main lobby has no objects, with a season or without one: only its corners change (`CORNERS`).
  lobby: { region: [1920, 910], small: [1366, 768], from: TALL, pieces: [] },
  classicList: {
    region: [1505, 699], small: [951, 557], from: WIDE, corners: "tl tr bl br",
    pieces: [
      { kind: "glow", colour: "deep", x: 112, y: -78, width: 1280, height: 660, opacity: 0.3, full: 0.3, anchor: [0.5, 0.5] },
      { kind: "rays", colour: "primary", x: 132, y: -98, width: 1240, height: 1240, from: -180, to: 0, count: 37, inner: 0.3, arcs: 3, opacity: 0.28, full: 0.16, anchor: [0.5, 1] },
      { kind: "beam", colour: "primary", x: 372, y: 0, width: 760, height: 520, opacity: 0.1, full: 0.1, anchor: [0.5, 0.5] },
      { kind: "tiles", x: 32, y: -2, width: 268, height: 648, opacity: 0.8, full: 0.18, anchor: [0, 0.5] },
      { kind: "tiles", x: 1208, y: -2, width: 268, height: 648, opacity: 0.8, full: 0.18, flip: true, anchor: [1, 0.5] },
      { kind: "object", name: "table", x: 276, y: 4, width: 953, height: 536, opacity: 1, full: 0.17, anchor: [0.5, 0.5] }
    ]
  },
  // What the rules leave empty in their column: 251 px in Latvian and English. `small` is the least it is shown in.
  classicSide: {
    region: [340, 251], small: [340, 150], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -30, y: 24, width: 400, height: 260, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "rays", colour: "primary", x: -60, y: 14, width: 460, height: 460, from: -180, to: 0, count: 19, inner: 0.2, arcs: 3, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "object", name: "fan", x: 62, y: 88, width: 220, height: 124, opacity: 1, full: 0.75, anchor: [0.5, 1] },
      { kind: "line", x: 25, y: 18, width: 290, height: 24, opacity: 0.85, full: 0.85, anchor: [0.5, 1] }
    ]
  },
  // Light under the path of the cup, and the cup itself only behind three stages and more: under two stands `cupPodium`.
  cupPath: {
    region: [1204, 714], small: [650, 575], from: TALL, corners: "bl br",
    pieces: [
      { kind: "glow", colour: "deep", x: -18, y: 277, width: 1240, height: 600, opacity: 0.36, full: 0.36, anchor: [0.5, 1] },
      { kind: "rays", colour: "gold", x: 122, y: 143, width: 960, height: 960, from: -180, to: 0, count: 33, inner: 0.3, arcs: 3, opacity: 0.36, full: 0.16, anchor: [0.5, 1] },
      { kind: "beam", colour: "gold", x: 342, y: 267, width: 520, height: 430, opacity: 0.1, full: 0.1, anchor: [0.5, 1] },
      { kind: "object", name: "cup", x: -5, y: 115, width: 1213, height: 682, opacity: 0, full: 0.2, anchor: [0.5, 1] }
    ]
  },
  // What two stages leave empty under the last line, down to the column's edge: 424 to 445 px by language.
  cupPodium: {
    region: [1204, 444], small: [650, 266], from: TALL,
    pieces: [{ kind: "object", name: "cup", x: -5, y: -155, width: 1213, height: 682, opacity: 0.91, full: 0.91, anchor: [0.5, 1] }]
  },
  // What the words leave empty in their column: 385 px in Latvian, and 149 once there is a last cup to tell of.
  cupKnow: {
    region: [339, 270], small: [339, 130], from: TALL, corners: "br",
    pieces: [
      { kind: "glow", colour: "deep", x: -11, y: 3, width: 360, height: 300, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "rays", colour: "primary", x: -61, y: 11, width: 460, height: 460, from: -180, to: 0, count: 19, inner: 0.2, arcs: 3, opacity: 0.32, full: 0.32, anchor: [0.5, 1] },
      { kind: "object", name: "fan", x: 63, y: 56, width: 214, height: 120, opacity: 1, full: 0.7, anchor: [0.5, 1] },
      { kind: "line", x: 25, y: 33, width: 290, height: 24, opacity: 0.85, full: 0.85, anchor: [0.5, 0] }
    ]
  },
  // On both sides of the arena's page, which is 1180 px wide and scrolls between them.
  bossArena: {
    region: [1893, 883], from: "(min-width: 1840px) and (min-height: 681px)",
    pieces: [
      { kind: "glow", colour: "deep", x: -83, y: 397, width: 520, height: 660, opacity: 0.6, full: 0.6, anchor: [0, 1] },
      { kind: "glow", colour: "danger", x: 1455, y: 397, width: 520, height: 660, opacity: 0.55, full: 0.55, anchor: [1, 1] },
      { kind: "beam", colour: "primary", x: 12, y: 77, width: 330, height: 760, opacity: 0.22, full: 0.22, anchor: [0, 1] },
      { kind: "beam", colour: "danger", x: 1550, y: 77, width: 330, height: 760, opacity: 0.22, full: 0.22, anchor: [1, 1] },
      { kind: "rays", colour: "primary", x: -383, y: 307, width: 1120, height: 1120, from: -128, to: -52, count: 17, inner: 0.3, arcs: 0, opacity: 0.42, full: 0.42, anchor: [0, 1] },
      { kind: "rays", colour: "danger", x: 1155, y: 307, width: 1120, height: 1120, from: -128, to: -52, count: 17, inner: 0.3, arcs: 0, opacity: 0.42, full: 0.42, anchor: [1, 1] },
      { kind: "object", name: "monolith", x: 29, y: 455, width: 296, height: 394, opacity: 1, full: 1, anchor: [0, 1] },
      { kind: "object", name: "monolith", tint: "danger", x: 1567, y: 455, width: 296, height: 394, opacity: 1, full: 1, anchor: [1, 1] }
    ]
  },
  // The light behind each portrait. It scrolls with the page, so it hangs on the portrait.
  "boss.architect": behindPortrait("primary", 0.22),
  "boss.warden": behindPortrait("guard", 0.24),
  "boss.raider": behindPortrait("danger", 0.26),
  // The line in the gap of 26 px under the portraits.
  bossLine: {
    region: [1180, 24], small: [1027, 24], from: TALL,
    pieces: [{ kind: "line", x: 0, y: 0, width: 1180, height: 24, opacity: 0.8, full: 0.8, anchor: [0.5, 0.5] }]
  },

  mpPublic: {
    region: [440, 640], small: [428, 578], from: WIDE, corners: "bl br",
    pieces: [
      { kind: "glow", colour: "deep", x: -80, y: 142, width: 600, height: 460, opacity: 0.32, full: 0.32, anchor: [0.5, 1] },
      { kind: "rays", colour: "primary", x: -80, y: 192, width: 600, height: 600, from: -180, to: 0, count: 25, inner: 0.3, arcs: 3, opacity: 0.26, full: 0.14, anchor: [0.5, 1] },
      { kind: "object", name: "table", x: 23, y: 249, width: 393, height: 221, opacity: 0.82, full: 0.18, anchor: [0.5, 0.5] },
      { kind: "line", x: 55, y: 582, width: 330, height: 24, opacity: 0.6, full: 0.6, anchor: [0.5, 1] }
    ]
  },
  mpPrivate: {
    region: [440, 640], small: [428, 578], from: WIDE, corners: "bl br",
    pieces: [
      { kind: "glow", colour: "deep", x: -81, y: 142, width: 600, height: 460, opacity: 0.32, full: 0.32, anchor: [0.5, 1] },
      { kind: "rays", colour: "primary", x: -81, y: 192, width: 600, height: 600, from: -180, to: 0, count: 25, inner: 0.3, arcs: 3, opacity: 0.26, full: 0.14, anchor: [0.5, 1] },
      { kind: "object", name: "lock", x: 96, y: 294, width: 252, height: 142, opacity: 0.82, full: 0.18, anchor: [0.5, 0.5] },
      { kind: "line", x: 54, y: 582, width: 330, height: 24, opacity: 0.6, full: 0.6, anchor: [0.5, 1] }
    ]
  },
  // Seen beside the columns and under them, not through them (mp-lobby.css): the rays only under them.
  mpShell: {
    region: [1919, 907], from: "(min-width: 1800px) and (min-height: 681px)",
    pieces: [
      { kind: "tiles", x: 14, y: 110, width: 282, height: 682, opacity: 0.96, full: 0.84, anchor: [0, 0.5] },
      { kind: "tiles", x: 1626, y: 110, width: 282, height: 682, opacity: 0.96, full: 0.84, flip: true, anchor: [1, 0.5] },
      { kind: "glow", colour: "deep", x: -60, y: 80, width: 420, height: 840, opacity: 0.3, full: 0.3, anchor: [0, 1] },
      { kind: "glow", colour: "deep", x: 1560, y: 80, width: 420, height: 840, opacity: 0.3, full: 0.3, anchor: [1, 1] },
      { kind: "rays", colour: "primary", x: 200, y: 200, width: 1520, height: 1520, from: -174, to: -6, count: 47, inner: 0.1, arcs: 0, opacity: 0.3, full: 0.3, anchor: [0.5, 1] },
      { kind: "line", x: 300, y: 824, width: 1320, height: 24, opacity: 0.7, full: 0.7, anchor: [0.5, 1] }
    ]
  },
  // The whole layer. In front of it is the list of the best, once it is so long that it comes near the right row of tiles.
  pyramidLobby: {
    region: [1893, 883], small: [1339, 741], from: TALL, corners: "bl br",
    pieces: [
      { kind: "glow", colour: "deep", x: 387, y: 57, width: 1120, height: 660, opacity: 0.42, full: 0.42, anchor: [0.5, 0.5] },
      { kind: "rays", colour: "gold", x: 307, y: -131, width: 1280, height: 1280, from: -180, to: 0, count: 45, inner: 0.2, arcs: 0, opacity: 0.36, full: 0.36, anchor: [0.5, 0.5] },
      { kind: "object", name: "chain", x: 27, y: 527, width: 690, height: 388, opacity: 0.69, full: 0.69, anchor: [0, 1] },
      { kind: "object", name: "chain", x: 1177, y: 527, width: 690, height: 388, opacity: 0.69, full: 0.17, flip: true, anchor: [1, 1] }
    ]
  },
  // The column of the best from 30 px over the end of the words above it, for the rays reach up there: what nobody on
  // the list leaves empty, or what the list itself stands on.
  pyramidBest: {
    region: [492, 330], small: [346, 463], from: TALL,
    pieces: [
      { kind: "glow", colour: "deep", x: 0, y: 24, width: 492, height: 340, opacity: 0.4, full: 0.4, anchor: [0.5, 0] },
      { kind: "rays", colour: "gold", x: 16, y: 4, width: 460, height: 460, from: -180, to: 0, count: 23, inner: 0.3, arcs: 3, opacity: 0.34, full: 0.14, anchor: [0.5, 0] },
      { kind: "object", name: "cup", x: -14, y: 76, width: 520, height: 293, opacity: 0.82, full: 0.17, anchor: [0.5, 0] }
    ]
  },
  // One line, over a level of practice. Each hangs on its level: where a level begins differs by 40 px between languages.
  pyramidLevel: {
    region: [412, 24], small: [298, 24], from: TALL,
    pieces: [{ kind: "line", x: 0, y: 0, width: 412, height: 24, opacity: 0.7, full: 0.7, anchor: [0.5, 0.5] }]
  },
  // The line under the tiles of the day, or under the emblem that takes their place.
  pyramidToday: {
    region: [740, 24], small: [584, 24], from: TALL,
    pieces: [{ kind: "line", x: 0, y: 0, width: 740, height: 24, opacity: 0.9, full: 0.9, anchor: [0.5, 0.5] }]
  },
  // Both are the whole window with the table in its middle. The table is a table already: beside it lie only loose tiles.
  waitingRoom: {
    region: [1918, 905], from: BESIDE_TABLE,
    pieces: [
      { kind: "glow", colour: "deep", x: 16, y: -25, width: 1400, height: 960, opacity: 0.3, full: 0.3, anchor: [0.5, 0.5] },
      { kind: "tiles", x: -6, y: 200, width: 205, height: 496, opacity: 0.8, full: 0.8, anchor: [0, 0.5] },
      { kind: "tiles", x: 1722, y: 120, width: 190, height: 460, opacity: 0.72, full: 0.72, flip: true, anchor: [1, 0.5] }
    ]
  },
  // While a match is on they are half as strong, and the light ends before the words round the table.
  table: {
    region: [1918, 905], from: BESIDE_TABLE,
    pieces: [
      { kind: "glow", colour: "deep", x: 296, y: 195, width: 840, height: 520, opacity: 0.22, full: 0.22, anchor: [0.5, 0.5] },
      { kind: "tiles", x: -6, y: 200, width: 205, height: 496, opacity: 0.4, full: 0.4, anchor: [0, 0.5] },
      { kind: "tiles", x: 1722, y: 300, width: 190, height: 460, opacity: 0.35, full: 0.35, flip: true, anchor: [1, 0.5] }
    ]
  },
  // The light behind a free seat that the player can fill, in the pixels of the table. The table is scaled to its window, so it hangs on the seat.
  freeSeat: { region: [276, 276], from: WIDE, pieces: [{ kind: "glow", colour: "primary", x: 0, y: 0, width: 276, height: 276, opacity: 0.24, full: 0.24, anchor: [0.5, 0.5] }] },
  // Round the scene, 620 px wide here, whose middle is at 520, 410: with it all of this gets smaller (daily-tree.css).
  // `full`: the tree is fully grown, there is none to come, and it has stars of its own.
  dailyTree: {
    region: [1040, 704], small: [899, 609], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: 200, y: 0, width: 640, height: 660, opacity: 0.7, full: 0.7, anchor: [0.5, 0.5] },
      { kind: "rays", colour: "primary", x: 0, y: 70, width: 1040, height: 1040, from: -160, to: -20, count: 29, inner: 0.2, arcs: 0, opacity: 0.26, full: 0.26, anchor: [0.5, 0.5] },
      { kind: "arch", x: 250, y: 64, width: 540, height: 640, opacity: 0.75, full: 0.75, anchor: [0.5, 0.5] },
      { kind: "ghostTree", x: 220, y: 10, width: 600, height: 540, opacity: 0.85, full: 0, anchor: [0.5, 0.5] },
      { kind: "beam", colour: "pale", x: 260, y: 70, width: 520, height: 560, opacity: 0.15, full: 0.15, anchor: [0.5, 0.5] },
      { kind: "sparks", x: 368, y: 161, width: 298, height: 275, at: [[8, 123, 8], [288, 73, 10], [248, 249, 6], [58, 269, 6], [152, 9, 9]], opacity: 1, full: 0, anchor: [0.5, 0.5] }
    ]
  },
  // The foot of the tree's window, from edge to edge: the tree's own decor hangs on its scene. It too has only a corner.
  dailyTreeFoot: { region: [1058, 170], small: [874, 170], from: WIDE, pieces: [] },
  // Light at the foot of the window. It ends where the cards of the lists begin, for they let it through.
  dailyTasks: {
    region: [1058, 731], small: [974, 647], from: WIDE,
    pieces: [
      { kind: "glow", colour: "gold", x: -31, y: 510, width: 1120, height: 340, opacity: 0.22, full: 0.22, anchor: [0.5, 1] },
      { kind: "glow", colour: "deep", x: -91, y: 480, width: 1240, height: 440, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "rays", colour: "gold", x: 229, y: 410, width: 600, height: 600, from: -180, to: 0, count: 33, inner: 0.335, arcs: 3, opacity: 0.28, full: 0.28, anchor: [0.5, 1] }
    ]
  },
  // What both lists leave empty under them, once the window has its full height: the same in every language.
  dailyCoins: {
    region: [1058, 206], from: "(min-width: 1101px) and (min-height: 860px)",
    pieces: [{ kind: "object", name: "coins", x: 6, y: -199, width: 1046, height: 588, opacity: 0.99, full: 0.99, anchor: [0.5, 1] }]
  },
  // In a lower window that is as little as 8 px. Under the shorter list there are 119 to 268, by window and language.
  dailyCoinsAside: {
    region: [497, 120], from: "(min-width: 1101px) and (min-height: 681px) and (max-height: 859px)",
    pieces: [{ kind: "object", name: "coins", x: 12, y: -76, width: 460, height: 259, opacity: 0.99, full: 0.99, anchor: [0.5, 1] }]
  },

  "store.slam_fx": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -106, y: 442, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "object", name: "chain", x: 20, y: 342, width: 872, height: 491, opacity: 0.66, full: 0.14, anchor: [0.5, 1] }
    ]
  },
  "store.tile_material": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -106, y: 431, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "object", name: "chain", x: 20, y: 334, width: 872, height: 491, opacity: 0.66, full: 0.14, anchor: [0.5, 1] }
    ]
  },
  "store.sound_pack": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -106, y: 432, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "object", name: "chain", x: 20, y: 234, width: 872, height: 491, opacity: 0.66, full: 0.14, anchor: [0.5, 1] }
    ]
  },
  "store.theme": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -106, y: 432, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "object", name: "chain", x: 20, y: 328, width: 872, height: 491, opacity: 0.66, full: 0.14, anchor: [0.5, 1] }
    ]
  },
  "store.title": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -106, y: 428, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "rays", colour: "gold", x: 164, y: 193, width: 580, height: 580, from: -180, to: 0, count: 33, inner: 0.26, arcs: 0, opacity: 0.3, full: 0.13, anchor: [0.5, 1] },
      { kind: "object", name: "fan", x: 275, y: 347, width: 365, height: 205, opacity: 0.66, full: 0.14, anchor: [0.5, 1] }
    ]
  },
  "store.nameplate": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -106, y: 435, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "rays", colour: "gold", x: 154, y: 184, width: 600, height: 600, from: -180, to: 0, count: 33, inner: 0.26, arcs: 0, opacity: 0.3, full: 0.13, anchor: [0.5, 1] },
      { kind: "object", name: "fan", x: 268, y: 343, width: 377, height: 212, opacity: 0.66, full: 0.14, anchor: [0.5, 1] }
    ]
  },
  "store.victory_fx": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -106, y: 434, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "rays", colour: "gold", x: -16, y: 136, width: 940, height: 940, from: -180, to: 0, count: 33, inner: 0.26, arcs: 0, opacity: 0.3, full: 0.13, anchor: [0.5, 1] },
      { kind: "object", name: "cup", x: -23, y: 175, width: 951, height: 535, opacity: 0.66, full: 0.14, anchor: [0.5, 1] }
    ]
  },
  "store.sticker_pack": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -106, y: 432, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "rays", colour: "gold", x: 149, y: 173, width: 610, height: 610, from: -180, to: 0, count: 33, inner: 0.26, arcs: 0, opacity: 0.3, full: 0.13, anchor: [0.5, 1] },
      { kind: "object", name: "fan", x: 265, y: 335, width: 384, height: 216, opacity: 0.66, full: 0.14, anchor: [0.5, 1] }
    ]
  },
  "store.banner": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -106, y: 437, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "object", name: "coins", x: -31, y: 274, width: 969, height: 545, opacity: 0.66, full: 0.14, anchor: [0.5, 1] }
    ]
  },
  "store.bot_assistant": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -106, y: 437, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "rays", colour: "primary", x: 54, y: 168, width: 800, height: 800, from: -180, to: 0, count: 33, inner: 0.4, arcs: 3, opacity: 0.28, full: 0.28, anchor: [0.5, 1] },
      { kind: "object", name: "table", x: 111, y: 223, width: 686, height: 386, opacity: 0.69, full: 0.42, anchor: [0.5, 1] }
    ]
  },
  // Shelves that are full: only the light at their foot.
  "store.tile_back": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [{ kind: "glow", colour: "deep", x: -106, y: 435, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] }]
  },
  "store.avatar_frame": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [{ kind: "glow", colour: "deep", x: -106, y: 436, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] }]
  },
  "store.medallion": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [{ kind: "glow", colour: "deep", x: -106, y: 435, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] }]
  },
  "store.vault_tier": {
    region: [918, 645], small: [918, 520], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -106, y: 433, width: 1120, height: 380, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "glow", colour: "deep", x: 74, y: 18, width: 760, height: 660, opacity: 0.45, full: 0.45, anchor: [0.5, 1] },
      { kind: "rays", colour: "gold", x: -166, y: 8, width: 1240, height: 1240, from: -170, to: -10, count: 37, inner: 0.3, arcs: 0, opacity: 0.28, full: 0.28, anchor: [0.5, 1] }
    ]
  },
  // Behind the thing picked: light in the middle of its picture, and at the button under it. The picture is as large in
  // every window, and so is the light: the region is that of the lowest one.
  storePicked: {
    region: [360, 369], from: WIDE,
    pieces: [
      { kind: "glow", colour: "deep", x: -55, y: -107, width: 470, height: 470, opacity: 0.8, full: 0.8, anchor: [0.5, 0] },
      { kind: "rays", colour: "gold", x: -80, y: -132, width: 520, height: 520, from: 0, to: 360, count: 49, inner: 0.47, arcs: 0, opacity: 0.24, full: 0.24, anchor: [0.5, 0] },
      { kind: "glow", colour: "gold", x: -30, y: 226, width: 420, height: 180, opacity: 0.3, full: 0.3, anchor: [0.5, 1] }
    ]
  },
  // Between the words of the thing picked and its button: how far apart they are differs by thing and by language.
  storePanel: {
    region: [324, 24], from: WIDE,
    pieces: [{ kind: "line", x: 12, y: 0, width: 300, height: 24, opacity: 0.85, full: 0.85, anchor: [0.5, 0.5] }]
  },
  // In the place of the friends nobody has yet, over the words that say so. In every window, for there is nothing else there.
  noFriends: {
    region: [600, 330], small: [360, 198], from: "all", below: 14,
    pieces: [
      { kind: "glow", colour: "deep", x: 0, y: -10, width: 600, height: 340, opacity: 0.5, full: 0.5, anchor: [0.5, 1] },
      { kind: "rays", colour: "primary", x: -20, y: -16, width: 640, height: 640, from: -174, to: -6, count: 25, inner: 0.3, arcs: 3, opacity: 0.32, full: 0.32, anchor: [0.5, 1] },
      { kind: "object", name: "chair", x: -12, y: -8, width: 624, height: 351, opacity: 1, full: 1, anchor: [0.5, 1] }
    ]
  },
  // The three empty places of Teams, each over the words that say what it waits for (components/decor/EmptyPlace.tsx).
  // In every window: they are measured by the room that is left.
  freePlaces: {
    region: [480, 270], small: [324, 182], from: "all", below: 12,
    pieces: [
      { kind: "glow", colour: "deep", x: 0, y: -12, width: 480, height: 290, opacity: 0.5, full: 0.5, anchor: [0.5, 1] },
      { kind: "rays", colour: "primary", x: 22, y: 0, width: 436, height: 436, from: -176, to: -4, count: 25, inner: 0.3, arcs: 3, opacity: 0.32, full: 0.32, anchor: [0.5, 1] },
      { kind: "object", name: "chair", x: -12, y: -9, width: 504, height: 283.5, opacity: 1, full: 1, anchor: [0.5, 1] }
    ]
  },
  noWords: {
    region: [480, 270], small: [352, 198], from: "all", below: 12,
    pieces: [
      { kind: "glow", colour: "deep", x: 0, y: -12, width: 480, height: 290, opacity: 0.5, full: 0.5, anchor: [0.5, 1] },
      { kind: "rays", colour: "primary", x: 30, y: 0, width: 420, height: 420, from: -176, to: -4, count: 25, inner: 0.3, arcs: 3, opacity: 0.32, full: 0.32, anchor: [0.5, 1] },
      { kind: "object", name: "envelope", x: 10, y: 8, width: 460, height: 258.75, opacity: 1, full: 1, anchor: [0.5, 1] }
    ]
  },
  noTeams: {
    region: [600, 340], small: [358, 203], from: "all", below: 12,
    pieces: [
      { kind: "glow", colour: "deep", x: 0, y: 0, width: 600, height: 350, opacity: 0.5, full: 0.5, anchor: [0.5, 1] },
      { kind: "rays", colour: "primary", x: -20, y: -6, width: 640, height: 640, from: -174, to: -6, count: 25, inner: 0.3, arcs: 3, opacity: 0.32, full: 0.32, anchor: [0.5, 1] },
      { kind: "beam", colour: "primary", x: 110, y: 36, width: 380, height: 190, opacity: 0.4, full: 0.4, anchor: [0.5, 1] },
      { kind: "object", name: "stand", x: 40, y: 88, width: 520, height: 292.5, opacity: 1, full: 1, anchor: [0.5, 1] },
      { kind: "sparks", x: 220, y: 40, width: 160, height: 110, at: [[20, 70, 6], [80, 20, 9], [136, 84, 7], [104, 58, 4]], opacity: 1, full: 1, anchor: [0.5, 1] }
    ]
  },
  // `full`: the tree has grown off it.
  treeScene: {
    region: [540, 540], from: WIDE, below: 14,
    pieces: [
      { kind: "object", name: "plinth", x: 122, y: 396, width: 296, height: 167, opacity: 1, full: 0, anchor: [0.5, 1] },
      { kind: "glow", colour: "primary", x: 122, y: 374, width: 296, height: 87, opacity: 0.4, full: 0, anchor: [0.5, 1] }
    ]
  }
} as const satisfies Record<string, Place>;

export type PlaceName = keyof typeof PLACES;

/** A picture that a season puts into a corner of a place. The side on which it is cut lies on the edge it grows from; it ends by itself everywhere else. */
export interface Corner {
  /** `bottom` lies in a lower corner, and is drawn for the left one; `top` hangs in an upper corner, and is drawn for the right one. In the other corner each is mirrored. */
  readonly picture: "bottom" | "top";
  readonly side: "left" | "right";
  /** How wide it is in the region `region`. How high, each season's picture says itself. */
  readonly width: number;
  /** How far down it hangs, where the head of the screen is over it. */
  readonly under?: number;
  /** It goes once there is something in the list in front of it. */
  readonly yields?: true;
  /** The narrowest region in which the words in front leave it free. */
  readonly least?: number;
}

const drifts = (left: number, right: number): readonly Corner[] => [
  { picture: "bottom", side: "left", width: left },
  { picture: "bottom", side: "right", width: right }
];
/** Under the goods of a shelf. A shelf that is full has none, as it has no object. */
const SHELF: readonly Corner[] = [{ picture: "bottom", side: "left", width: 330, yields: true }];

/** What every season puts into the corners of the places, each its own two pictures. */
export const CORNERS: Readonly<Partial<Record<PlaceName, readonly Corner[]>>> = {
  lobby: drifts(360, 230),
  classicList: [
    { picture: "bottom", side: "left", width: 470, yields: true },
    { picture: "top", side: "right", width: 430, yields: true }
  ],
  cupPath: [{ picture: "top", side: "right", width: 400, least: 1190 }],
  bossArena: [...drifts(400, 400), { picture: "top", side: "right", width: 330, under: 72 }],
  pyramidLobby: [
    { picture: "bottom", side: "left", width: 420 },
    { picture: "bottom", side: "right", width: 420, yields: true }
  ],
  mpShell: [...drifts(470, 470), { picture: "top", side: "right", width: 296, under: 84 }],
  waitingRoom: drifts(320, 196),
  table: drifts(320, 420),
  dailyTreeFoot: [{ picture: "bottom", side: "left", width: 330 }],
  "store.slam_fx": SHELF,
  "store.tile_material": SHELF,
  "store.sound_pack": SHELF,
  "store.theme": SHELF,
  "store.title": SHELF,
  "store.nameplate": SHELF,
  "store.victory_fx": SHELF,
  "store.sticker_pack": SHELF,
  "store.banner": SHELF,
  "store.bot_assistant": SHELF
};

/** On these Crystal Cave has crystals of its own in the same corners, near the eye. */
const CAVE_STANDS: ReadonlySet<PlaceName> = new Set(["lobby", "mpShell", "waitingRoom", "table"]);

/** What lies in the corners of a place in a look. Without pictures of its own (`base`) it has nothing there. */
export function cornersOf(place: PlaceName, look: "base" | SceneLook): readonly Corner[] {
  const isFree = look !== "base" && !(look === "crystal-cave" && CAVE_STANDS.has(place));
  return (isFree ? CORNERS[place] : undefined) ?? [];
}

/** The acorn, the sprout and the sapling stand on the pedestal of `treeScene`, higher than the ground by `lift` pixels of the scene. The larger trees have a base of their own. */
export const PEDESTAL = { steps: [0, 1, 2], lift: 78 } as const;

/** How much smaller all of a place is in a region of the size `size`. Nothing is ever larger than drawn. */
export const scaleIn = (region: Size, size: Size): number => Math.min(1, size[0] / region[0], size[1] / region[1]);

/** Where a piece lies in a region of the size `size`. Its distance from its anchor shrinks with it. */
export function boxIn(region: Size, size: Size, { x, y, width, height, anchor }: Box & Pick<Standing, "anchor">): Box {
  const scale = scaleIn(region, size);
  const along = (side: 0 | 1, at: number): number => anchor[side] * size[side] + (at - anchor[side] * region[side]) * scale;
  return { x: along(0, x), y: along(1, y), width: width * scale, height: height * scale };
}

/** The air between the goods on a shelf and the object under them. */
const AIR = 16;

/** How far the object of a place goes down, in a region of the size `size`, to stand clear of what ends at `end` there. Undefined: it has no room, or there is none. */
export function dropUnder({ region, pieces }: Place, size: Size, end: number): number | undefined {
  const object = pieces.find(({ kind }) => kind === "object");
  if (object === undefined) return undefined;
  const { y, height } = seenOf(object, boxIn(region, size, object));
  const drop = Math.max(0, end + AIR - y);
  return y + drop + height <= size[1] ? drop : undefined;
}

/** What the eye sees of a piece that lies in `box`. */
export function seenOf(piece: Piece, box: Box): Box {
  const picture = piece.kind === "object" ? OBJECTS[piece.name] : piece.kind === "tiles" ? ROW : undefined;
  if (picture === undefined) return box;
  const [left, top, right, bottom] = picture.seen;
  const start = "flip" in piece ? 1 - right : left;
  return { x: box.x + start * box.width, y: box.y + top * box.height, width: (right - left) * box.width, height: (bottom - top) * box.height };
}
