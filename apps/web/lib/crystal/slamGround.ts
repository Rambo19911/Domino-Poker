import { seed } from "./motion";
import { BEDS, CROWN, SCENE, SPLINTERS, type Bed, type CrownCrystal, type Cut } from "./slamStones";

/**
 * Where all of Crystal Slam lies: the crown round the tile, the cracks that run from under it, the beds of young crystals on
 * them, and what flies. It is the same scene each time. Sizes are in 1/57 of a tile's width, from the middle of the slammed
 * tile, and that stands upright; times are in milliseconds.
 */

export const TILE = { width: 57, height: 102 } as const;
const FULL = Math.PI * 2;
/** One pixel of the sheet here. */
export const STONE = 56 / SCENE.tile;

export interface Spot {
  readonly x: number;
  readonly y: number;
}

/** A point of a crack, and how far along the crack it is. */
export interface Step extends Spot {
  readonly far: number;
}

export interface Crystal {
  readonly cut: Cut;
  readonly ring: CrownCrystal[4];
  /** From its foot to the corner of its picture, in pixels of the sheet. */
  readonly corner: Spot;
  readonly foot: Spot;
  readonly tip: Spot;
  /** The way it grows, in radians. */
  readonly angle: number;
  /** It comes so long after the first. */
  readonly late: number;
  /** A number of its own, 0 to 1. */
  readonly chance: number;
}

export interface GrownBed extends Step {
  readonly stone: Bed;
  readonly color: string;
  readonly turn: number;
  readonly size: number;
  readonly late: number;
  /** The splinters it breaks into, by their place among six. */
  readonly breaksInto: readonly number[];
}

/** A piece on its way back into the tile. */
export interface Shard extends Spot {
  /** So long after the crown begins to break. */
  readonly after: number;
  /** Which of the splinters. */
  readonly nth: number;
  readonly turn: number;
  readonly spin: number;
  readonly size: number;
  /** How far it is thrown out before it falls back, and how much it swerves then. */
  readonly out: number;
  readonly bend: number;
}

const placed = (x: number, y: number): Spot => ({ x: (x - SCENE.middle) * STONE, y: (y - SCENE.middle) * STONE });
const row = <T>(count: number, of: (nth: number) => T): readonly T[] => Array.from({ length: count }, (_, nth) => of(nth));

const RING_LATE = [70, 25, 0, 95] as const;

function crystalOf([x, y, width, height, ring, left, top, footX, footY, tipX, tipY]: CrownCrystal, nth: number): Crystal {
  return {
    cut: [x, y, width, height],
    ring,
    corner: { x: left - footX, y: top - footY },
    foot: placed(footX, footY),
    tip: placed(tipX, tipY),
    angle: Math.atan2(tipY - footY, tipX - footX),
    late: RING_LATE[ring] + seed(nth) * 75,
    chance: seed(nth * 3)
  };
}

/** The low ones first: the tall ones and the gold stand before them. */
export const CROWN_CRYSTALS: readonly Crystal[] = CROWN.map(crystalOf).sort((a, b) => (b.ring % 3) - (a.ring % 3));

const CRACKS = 9;
/** The shortest way from one angle to another. */
const between = (from: number, to: number): number => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** The way of one crack, from the edge of the tile outwards; `forks`: where a twig leaves it, and with what angle. */
function crackOf(nth: number): { readonly way: readonly Step[]; readonly twigs: readonly (readonly Step[])[] } {
  const long = 300 + 210 * seed(nth + 3);
  let angle = (FULL * (nth + 0.5 * seed(nth + 40))) / CRACKS + 0.12;
  let at: Step = { x: 26 * Math.cos(angle), y: 46 * Math.sin(angle), far: 0 };
  const [way, twigs]: [Step[], (readonly Step[])[]] = [[at], []];
  while (at.far < long) {
    const step = 17 + 25 * seed(nth * 31 + at.far);
    angle += (seed(nth * 17 + at.far * 3.1) - 0.5) * 0.95;
    angle += between(angle, Math.atan2(at.y, at.x)) * 0.42;
    at = { x: at.x + step * Math.cos(angle), y: at.y + step * 0.86 * Math.sin(angle), far: at.far + step };
    way.push(at);
    if (at.far > 60 && seed(nth * 7 + at.far) > 0.66) twigs.push(twigOf(at, angle, nth));
  }
  return { way, twigs };
}

function twigOf(from: Step, along: number, nth: number): readonly Step[] {
  const { far } = from;
  let angle = along + (seed(far + nth) > 0.5 ? 1 : -1) * (0.7 + 0.5 * seed(far));
  let at = from;
  const way = [at];
  for (let one = 0; one < 4; one++) {
    const step = 12 + 16 * seed(one + far * 2 + nth);
    angle += (seed(one * 9 + far) - 0.5) * 0.9;
    at = { x: at.x + step * Math.cos(angle), y: at.y + step * Math.sin(angle), far: at.far + step };
    way.push(at);
  }
  return way;
}

const ALL_CRACKS = row(CRACKS, crackOf);
/** The cracks, and their twigs, which are half as wide. */
export const CRACK_WAYS: readonly { readonly wide: number; readonly ways: readonly (readonly Step[])[] }[] = [
  { wide: 1, ways: ALL_CRACKS.map(({ way }) => way) },
  { wide: 0.5, ways: ALL_CRACKS.flatMap(({ twigs }) => twigs) }
];

/** So far along a crack its beds stand: amethyst first, then sapphire, then twice emerald. */
const BED_AT = [168, 262, 356, 450] as const;
const STONES = {
  amethyst: { first: 6, of: 2, color: "#e3a6ff", breaksInto: [0, 1, 2] },
  sapphire: { first: 0, of: 3, color: "#7ab4ff", breaksInto: [3] },
  emerald: { first: 3, of: 3, color: "#69f0ae", breaksInto: [4] }
} as const;
const BED_OF = [STONES.amethyst, STONES.sapphire, STONES.emerald, STONES.emerald] as const;

function bedOf(way: readonly Step[], crack: number, nth: 0 | 1 | 2 | 3): GrownBed | null {
  const from = BED_AT[nth] - 34 + 50 * seed(crack * 3 + nth);
  const spot = way.find(({ far }) => far >= from);
  if (spot === undefined || seed(crack * 11 + nth * 5) < 0.16) return null;
  const { first, of, color, breaksInto } = BED_OF[nth];
  // The emeralds of one crack are not alike.
  const which = first + ((nth > 1 ? crack + nth : crack) % of);
  return { ...spot, stone: BEDS[which]!, color, breaksInto, turn: seed(crack * 5 + nth) * FULL, size: (0.62 + 0.38 * seed(crack + nth * 7)) * (nth === 0 ? 0.8 : 1), late: 60 + spot.far * 0.92 };
}

export const GROWN_BEDS: readonly GrownBed[] = ALL_CRACKS.flatMap(({ way }, crack) => ([0, 1, 2, 3] as const).flatMap((nth) => bedOf(way, crack, nth) ?? []));

/** When a bed breaks, counted from when the crown begins to: the farthest goes first. */
export const bedBreaks = (far: number): number => (450 - far) * 0.3;

type Broken = Spot & Pick<Shard, "after"> & { readonly look: number };

const ofCrystal = ({ foot, tip, ring }: Crystal, nth: number): readonly Broken[] =>
  row(ring === 0 ? 5 : 2, (one) => {
    const up = seed(nth * 7 + one);
    return { x: foot.x + (tip.x - foot.x) * up, y: foot.y + (tip.y - foot.y) * up, after: 95 + 60 * (1 - up), look: ring === 3 ? 5 : (nth + one) % 3 };
  });

const ofBed = ({ x, y, far, breaksInto }: GrownBed, nth: number): readonly Broken[] =>
  row(4, (one) => ({ x: x + 40 * (seed(nth + one) - 0.5), y: y + 40 * (seed(nth * 3 + one) - 0.5), after: bedBreaks(far) - 70, look: breaksInto[one % breaksInto.length]! }));

const flying = ({ look, ...from }: Broken, nth: number): Shard => ({
  ...from,
  nth: (look + 6 * (nth % 2)) % SPLINTERS.length,
  turn: seed(nth) * FULL,
  spin: (seed(nth * 13) - 0.5) * 9,
  size: 0.4 + 0.75 * seed(nth * 17) ** 1.5,
  out: 26 + 60 * seed(nth * 5),
  bend: (seed(nth * 19) - 0.5) * 1.5
});

/** What the crown breaks into, and what the crown and the beds do. */
export const CROWN_SHARDS: readonly Shard[] = CROWN_CRYSTALS.flatMap(ofCrystal).map(flying);
export const ALL_SHARDS: readonly Shard[] = [...CROWN_CRYSTALS.flatMap(ofCrystal), ...GROWN_BEDS.flatMap(ofBed)].map(flying);

/** Light on its way in to the tile while the table draws breath. */
export const MOTES = row(150, (nth) => ({
  angle: seed(nth) * FULL,
  from: 150 + 330 * seed(nth * 3),
  at: seed(nth * 7) * 315,
  color: (["#c98bff", "#6aa8ff", "#5cf0a8", "#ffd27a"] as const)[nth % 4]!,
  size: 0.8 + 1.8 * seed(nth * 11)
}));

/** Thrown off the tile as it has taken all the stones in. */
export const DUST = row(170, (nth) => ({ angle: seed(nth * 2) * FULL, speed: 90 + 520 * seed(nth * 5) ** 1.8, size: 0.7 + 2.1 * seed(nth * 9), color: nth % 5 < 3 ? "#ffd98a" : "#d5a6ff" }));

/** Stars that flash on the tips of the crown. */
export const GLINTS = CROWN_CRYSTALS.filter(({ ring }) => ring < 2).map(({ tip, ring }, nth) => ({ ...tip, at: 260 + 900 * seed(nth * 23), size: ring === 0 ? 26 : 15 }));

/** Light that comes up from under the tile. */
export const RAYS = row(16, (nth) => ({ turn: (nth / 16) * FULL, speed: nth % 2 === 0 ? -0.000154 : 0.00022, half: 0.045 + 0.06 * seed(nth * 9), long: 360 + 170 * seed(nth * 4), phase: nth, isGold: nth % 3 === 0 }));
