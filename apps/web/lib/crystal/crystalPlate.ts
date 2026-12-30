import { CRYSTAL_PLATE_SHEET } from "../store/shopArt";
import { forever, goesWith, once } from "./motion";
import type { Piece, Sheet } from "./sheet";

/**
 * Crystal Nameplate: a plate cut out of one stone, as long as the name on it. It has two ends, and between them its middle over
 * and over. A length here is in pixels of a name whose letters are 14 high (`--piece-px`).
 */

export const SHEET: Sheet = { src: CRYSTAL_PLATE_SHEET, size: [616, 532], unit: 4 };

interface Stone {
  readonly middle: Piece;
  readonly left: Piece;
  readonly right: Piece;
}
export const CALM: Stone = { middle: [0, 0, 616, 104, 0, 48], left: [2, 214, 149, 158, 0, 19], right: [153, 214, 149, 158, 0, 19] };
/** The stone with its light on. */
export const LIT: Stone = { middle: [0, 106, 616, 104, 0, 48], left: [304, 214, 149, 158, 0, 19], right: [455, 214, 149, 158, 0, 19] };
/** Its middle is on the plate's left end, halfway down. */
export const SPARK: Piece = [2, 374, 156, 156, -78, 22];

/** The light: how often it goes along the plate, for how long, how wide it is, and how long after one player's it begins on the next one's. */
const LIGHT = { every: 7000, lasts: 1500, wide: 74, next: 900 } as const;
/** The crystals reach so far out of the plate. */
const REACH = 32;
/** The points of the setting are so far out of it. */
const POINT = 12;
/** From the middle of the plate to the gold on its edge. */
const EDGE = 11;
const ROUND_MS = 900;

/** So many whole plates, and so many pixels, from the plate's left end: the plate is what its lengths are measured by (`cqw`). */
const along = (plates: 0 | 1, px: number): string => `calc(${plates * 100}cqw ${px < 0 ? "-" : "+"} ${Math.abs(px)} * var(--piece-px))`;

interface Glint {
  readonly at: string;
  readonly down?: number;
  readonly size: number;
  readonly turn?: number;
  readonly opacity: number;
  readonly offset?: number;
}
const glint = ({ at, down = 0, size, turn = 0, opacity, offset }: Glint): Keyframe => ({
  transform: `translate(${at}, ${along(0, down)}) rotate(${turn}deg) scale(${size})`,
  opacity,
  ...(offset === undefined ? {} : { offset })
});

/** A window goes along the plate, and what is lit in it goes the other way, and so stands still. Where it arrives a spark is struck. */
export function shine(plate: HTMLElement): readonly (Animation | undefined)[] {
  const light = plate.querySelector(".crystalPlateLight")!;
  const more = { delay: LIGHT.next * [...document.querySelectorAll(".crystalPlateLight")].indexOf(light) };
  const passed = LIGHT.lasts / LIGHT.every;
  const at = (x: string, offset: number, opacity: number): Keyframe => ({ transform: `translateX(${x})`, offset, opacity });
  const [before, past] = [along(0, -LIGHT.wide), along(1, 2 * REACH)];
  const [beforeBack, pastBack] = [along(0, LIGHT.wide), `calc(-1 * ${past})`];
  const tip = along(1, POINT + 2);
  const out = { at: tip, size: 0.1, opacity: 0 };
  return [
    forever(light, [at(before, 0, 1), at(past, passed, 1), at(past, passed + 0.001, 0), at(past, 1, 0)], LIGHT.every, more),
    forever(plate.querySelector(".crystalPlateLit")!, [at(beforeBack, 0, 1), at(pastBack, passed, 1), at(pastBack, 1, 1)], LIGHT.every, more),
    forever(
      plate.querySelector(".crystalPlateSpark")!,
      [
        glint({ ...out, offset: 0 }),
        glint({ ...out, offset: passed * 0.82 }),
        glint({ at: tip, size: 0.62, turn: 20, opacity: 1, offset: passed * 0.97 }),
        glint({ at: tip, size: 0.05, turn: 45, opacity: 0, offset: passed * 1.25 }),
        glint({ at: tip, size: 0.05, turn: 45, opacity: 0, offset: 1 })
      ],
      LIGHT.every,
      more
    )
  ];
}

/** Its player has the turn: the stone breathes light from within. */
export function glow(plate: HTMLElement): readonly (Animation | undefined)[] {
  return [forever(plate.querySelector(".crystalPlateCore")!, [{ opacity: 0.25 }, { opacity: 0.85 }], 1200, { direction: "alternate", easing: "ease-in-out" })];
}

/** A trick won: one spark runs along the gold, over the upper edge and back under the lower one, and the stone flashes. Both are elements of their own: two motions of one thing the graphics card takes neither of. */
export function sparkRound(plate: HTMLElement): void {
  const flash = twin(plate.querySelector<HTMLElement>(".crystalPlateCore")!);
  goesWith(flash, once(flash, [{ opacity: 0 }, { opacity: 1, offset: 0.3 }, { opacity: 0 }], ROUND_MS));

  const spark = twin(plate.querySelector<HTMLElement>(".crystalPlateSpark")!);
  const start = along(0, -POINT - 2);
  const farEdge = along(1, 0);
  const frames = [
    glint({ at: start, size: 0.2, opacity: 0 }),
    glint({ at: along(0, -2), down: -EDGE, size: 0.55, turn: 60, opacity: 1, offset: 0.1 }),
    glint({ at: farEdge, down: -EDGE, size: 0.62, turn: 300, opacity: 1, offset: 0.46 }),
    glint({ at: along(1, POINT + 6), size: 0.95, turn: 360, opacity: 1, offset: 0.55 }),
    glint({ at: farEdge, down: EDGE, size: 0.62, turn: 420, opacity: 1, offset: 0.64 }),
    glint({ at: along(0, 0), down: EDGE, size: 0.5, turn: 660, opacity: 0.9, offset: 0.94 }),
    glint({ at: start, size: 0.1, turn: 720, opacity: 0 })
  ];
  goesWith(spark, once(spark, frames, ROUND_MS));
}

/** The same thing once more, over it. */
function twin(element: HTMLElement): HTMLElement {
  const copy = element.cloneNode(true) as HTMLElement;
  element.after(copy);
  return copy;
}
