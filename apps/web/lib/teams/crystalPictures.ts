const FOLDER = "/assets/teams/crystal";
/** The pictures are numbered by kind and level: K007 is the still of level 7. */
const numbered = (kind: 0 | 1 | 2, level: number): string => `${FOLDER}/K${kind}${String(level).padStart(2, "0")}-level-${level}`;

/** All pictures of the crystal are as large as each other, on clear ground: it stands on its pedestal, with its shadow and with no lamp lit. */
export const CRYSTAL_SIZE = { width: 1008, height: 1065 } as const;

/** The crystal of a level, 0 to 30: as it stands, and as it moves. */
export const crystalPictures = (level: number) => ({ still: `${numbered(0, level)}.avif`, loop: `${numbered(1, level)}.avif` }) as const;

/** Where the heart of such a crystal is, as a part of the picture's height: a small one is all just over the pedestal. */
export const heartOf = (level: number): number => Math.max(0.52, 0.735 - 0.024 * level);

/** The film in which the crystal of the level before grows to this one, 1 to 30. */
export const crystalGrowth = (level: number): string => `${numbered(2, level - 1)}-to-${level}.avif`;

/** The light of all ten lamps, as large as the crystal's picture. One lamp is what is seen of it through an oval with soft edges. */
export const LAMP_LIGHT = `${FOLDER}/K300-lamps.avif`;

/** Such an oval: its middle, and half its width. `x` and `rx` are parts of the picture's width, `y` of its height. */
export interface Lamp {
  readonly x: number;
  readonly y: number;
  readonly rx: number;
}

const LEFT_LAMPS: readonly Lamp[] = [
  { x: 0.20906, y: 0.83325, rx: 0.02185 },
  { x: 0.25201, y: 0.84086, rx: 0.02185 },
  { x: 0.31041, y: 0.84711, rx: 0.02939 },
  { x: 0.38101, y: 0.85157, rx: 0.03538 },
  { x: 0.45943, y: 0.85389, rx: 0.03923 }
];

/** The lamps round the front of the pedestal from left to right, the same at every level. */
export const LAMPS: readonly Lamp[] = [...LEFT_LAMPS, ...LEFT_LAMPS.map((lamp) => ({ ...lamp, x: 1 - lamp.x })).reverse()];
