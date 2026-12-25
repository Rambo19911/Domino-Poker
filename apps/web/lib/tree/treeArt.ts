import type { TreeView } from "@domino-poker/shared";

import type { StepNumber } from "./treeView";

/** The pictures of the tree and the size of each file: what hangs on a tree has its place before the tree is loaded. */
const SIZES = {
  acorn: [173, 236],
  fruit: [115, 144],
  "step-1": [362, 380],
  "step-2": [494, 660],
  "step-3": [671, 709],
  "step-4": [672, 709],
  "step-5": [634, 710]
} as const;

type PictureName = keyof typeof SIZES;

export function treePicture(name: PictureName): { readonly src: string; readonly width: number; readonly height: number } {
  const [width, height] = SIZES[name];
  return { src: `/assets/daily/tree/${name}.webp`, width, height };
}

export const TREE_PICTURES: readonly string[] = (Object.keys(SIZES) as PictureName[]).map((name) => treePicture(name).src);

/** How a tree stands on the scene, which is drawn 540 px wide and high. */
interface Stand {
  readonly picture: PictureName;
  readonly height: number;
}

interface Bearing extends Stand {
  /** The width of a fruit. */
  readonly fruit: number;
  /** Where its three fruits hang, from the left to the right: the middle of a fruit's upper edge, in parts of the tree's picture. */
  readonly places: readonly [Place, Place, Place];
}

type Place = readonly [left: number, top: number];

export const ACORN: Stand = { picture: "acorn", height: 118 };

export const TREES: Readonly<Record<StepNumber, Bearing>> = {
  1: { picture: "step-1", height: 190, fruit: 42, places: [[0.12, 0.02], [0.5, -0.2], [0.9, 0.02]] },
  2: { picture: "step-2", height: 330, fruit: 50, places: [[0.17, 0.36], [0.53, 0.12], [0.84, 0.4]] },
  3: { picture: "step-3", height: 400, fruit: 58, places: [[0.2, 0.42], [0.5, 0.16], [0.8, 0.42]] },
  4: { picture: "step-4", height: 450, fruit: 62, places: [[0.2, 0.43], [0.5, 0.2], [0.8, 0.43]] },
  5: { picture: "step-5", height: 500, fruit: 66, places: [[0.2, 0.36], [0.5, 0.15], [0.8, 0.36]] }
};

/** Which of the three places are taken by none, one, two or three fruits: one hangs in the middle, two at the sides. */
const TAKEN: readonly (readonly (0 | 1 | 2)[])[] = [[], [1], [0, 2], [0, 1, 2]];

export type HangingFruit = TreeView["waiting"][number] & { readonly place: Place };

/** The fruit that waits, each in its place, the oldest at the left. */
export function hangingFruit({ places }: Pick<Bearing, "places">, waiting: TreeView["waiting"]): readonly HangingFruit[] {
  return waiting.map((fruit, nth) => ({ ...fruit, place: places[TAKEN[waiting.length]![nth]!] }));
}
