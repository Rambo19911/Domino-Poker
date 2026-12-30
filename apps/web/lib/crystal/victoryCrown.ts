import { SHOWN_MS } from "../victory/effects/victoryFx";
import { seed } from "./motion";
import type { Motions } from "./motions";
import { drawn, light, one, part } from "./parts";
import type { Pieces } from "./sheet";
import { BAND, CHUNKS, GRAINS, RAYS, RIM, TALL, YOUNG } from "./victoryPieces";
import { AT, SOFT, type Extent } from "./victoryTimes";

/** The last act of Crystal Victory: out of the light a crown of crystals grows, the crest rises over it, and the winner looks out of its gold. */

/** Past its place, and back to it. */
const BACK = "cubic-bezier(.25,1.6,.45,1)";

/** In the order in which they lie over one another; the winner's own picture is between `front` and `rings`. */
export interface Crown {
  readonly rays: readonly HTMLElement[];
  readonly glow: HTMLElement;
  /** Pieces of the ice that stay in the air. */
  readonly afloat: HTMLElement;
  readonly tall: readonly HTMLElement[];
  readonly behind: HTMLElement;
  readonly band: HTMLElement;
  readonly young: readonly HTMLElement[];
  readonly rim: HTMLElement;
  readonly front: HTMLElement;
  /** All that is crystal once more, with its light on: behind the crest and before it. */
  readonly lit: readonly HTMLElement[];
  readonly rings: readonly HTMLElement[];
  readonly gold: HTMLElement;
}

export function crownParts(): Crown {
  const [tall, young, band, rim] = [drawn(TALL), drawn(YOUNG), one(BAND), one(RIM)];
  const lit = [part("icyLit", ...drawn(TALL)), part("icyLit", ...drawn(YOUNG), one(BAND))] as const;
  return {
    rays: drawn(RAYS).map((ray) => part("icyRays", ray)),
    glow: light("icyGlow"),
    afloat: part("icyAir"),
    tall,
    // The one in the middle stands before those beside it.
    behind: part("icyCrown icyFan", ...[...tall].reverse(), lit[0]),
    band,
    young,
    rim,
    front: part("icyCrown", band, ...young, lit[1], rim),
    lit,
    rings: [light("icyRing"), light("icyRing")],
    gold: part("icyAir")
  };
}

/** `address`: of its picture. */
export function crestPart(address: string): HTMLElement {
  const crest = part("icyCrest", light("icyCrestPicture"), part("icySweep", light("")));
  crest.style.setProperty("--crest", `url(${address})`);
  return crest;
}

/** The light behind it, the gold, the crystals one after another from the middle, and at last the ring with the winner in it. */
export function riseCrown(motions: Motions, { rays, glow, tall, band, young, rim, lit }: Crown, face: HTMLElement): void {
  motions.plays(glow, [{ opacity: 0, transform: "scale(.3)" }, { opacity: 1, transform: "scale(1.5)", offset: 0.3 }, { opacity: 0.8, transform: "none" }], AT.breaks, 1100, { easing: "ease-out" });
  rays.forEach((ray, nth) => {
    motions.plays(ray.firstElementChild!, [{ opacity: 0, transform: "scale(.2)" }, { opacity: 1, transform: "scale(1.2)", offset: 0.4 }, { opacity: nth === 0 ? 0.85 : 0.6, transform: "none" }], AT.breaks + nth * 90, 1300, { easing: "ease-out" });
    motions.lives(ray, [{ transform: `rotate(${nth * 60}deg)` }, { transform: `rotate(${nth * 60 + (nth === 0 ? 360 : -360)}deg)` }], nth === 0 ? 61_000 : 47_000);
  });
  motions.plays(band, [{ opacity: 0, transform: "translateY(120px) scale(.5)" }, { opacity: 1, offset: 0.4 }, { opacity: 1, transform: "none" }], AT.crest - 60, 360, { easing: BACK });
  growOutOfFoot(tall, TALL);
  tall.forEach((crystal, nth) =>
    motions.plays(crystal, [
      { transform: "scale(.2, .05)", opacity: 0 },
      { opacity: 1, offset: 0.12 },
      { transform: "scale(1.06, 1.13)", opacity: 1, offset: 0.55, easing: "ease-in-out" },
      { transform: "scale(.99, .975)", opacity: 1, offset: 0.78, easing: "ease-in-out" },
      { transform: "none", opacity: 1 }
    ], AT.crest + 40 + Math.ceil(nth / 2) * 34, 460, { easing: "cubic-bezier(.15,.7,.3,1)" })
  );
  growOutOfFoot(young, YOUNG);
  young.forEach((crystal, nth) =>
    motions.plays(crystal, [{ transform: "scale(.2, .05)", opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: "scale(1.05, 1.18)", opacity: 1, offset: 0.6 }, { transform: "none", opacity: 1 }], AT.crest + 260 + Math.floor(nth / 2) * 36, 330, { easing: SOFT })
  );
  for (const round of [rim, face]) {
    motions.plays(round, [{ transform: "scale(1.9)", opacity: 0 }, { opacity: 1, offset: 0.5 }, { transform: "scale(.95)", opacity: 1, offset: 0.75 }, { transform: "none", opacity: 1 }], AT.crest + 330, 330, { easing: "cubic-bezier(.4,0,.6,1)" });
  }
  // It lives to the end: light goes through the crystals, and gathers once more before it is over.
  const glows = [[0, 0], [1, 0.06], [0.3, 0.22], [0.24, 0.38], [0.6, 0.52], [0.24, 0.66], [0.24, 0.82], [1, 0.92], [0.4, 1]].map(([opacity, offset]): Keyframe => ({ opacity: opacity!, offset: offset! }));
  for (const light of lit) motions.plays(light, glows, AT.crest + 300, SHOWN_MS - AT.crest - 300);
}

/** The lower end of a crystal's picture, on the side on which the middle of the crown lies. */
function growOutOfFoot(crystals: readonly HTMLElement[], { pieces }: Pieces): void {
  crystals.forEach((crystal, nth) => {
    const [, , width, , left] = pieces[nth]!;
    crystal.style.transformOrigin = `${100 * Math.max(0, Math.min(1, -left / width))}% 100%`;
  });
}

/** It turns as it comes out of the depth. `from`: later, if its picture has come later. */
export function riseCrest(motions: Motions, crest: HTMLElement, from: number): void {
  motions.plays(crest, [
    { transform: "perspective(900px) translate3d(0, 190px, -500px) rotateY(-150deg)", opacity: 0 },
    { opacity: 1, offset: 0.15 },
    { transform: "perspective(900px) translate3d(0, -26px, 90px) rotateY(14deg)", opacity: 1, offset: 0.68, easing: "ease-in-out" },
    { transform: "perspective(900px) translate3d(0, 0, 0) rotateY(0deg)", opacity: 1 }
  ], from, 780, { easing: "cubic-bezier(.2,.75,.35,1)" });
  const beside = (percent: number) => ({ transform: `translate(${percent}%, 0) rotate(18deg)` });
  const across = "cubic-bezier(.45,0,.4,1)";
  motions.timed(crest.querySelector(".icySweep > i")!, [
    { at: 2650, ...beside(-190), easing: across },
    { at: 3410, ...beside(190), easing: "step-end" },
    { at: AT.last - 150, ...beside(-190), easing: across },
    { at: AT.last + 610, ...beside(190) }
  ]);
}

/** Who has won, in words, and two rings of light: one as they are told of, one as it ends. */
export function tell(motions: Motions, { rings }: Crown, words: HTMLElement): void {
  motions.plays(words, [{ opacity: 0 }, { opacity: 1 }], AT.title - 60, 200);
  [AT.title, AT.name].forEach((at, nth) => motions.plays(words.children[nth]!, [{ opacity: 0, transform: "scale(1.6)" }, { opacity: 1, transform: "none" }], at, 360, { easing: SOFT }));
  for (const [nth, at, size] of [[0, AT.crest + 640, 1], [1, AT.ring, 1.25]] as const) {
    motions.plays(rings[nth]!, [{ transform: "scale(.12)", opacity: 0 }, { opacity: 1, offset: 0.1 }, { transform: `scale(${size})`, opacity: 0 }], at, 660, { easing: SOFT });
  }
}

/** Gold is thrown up as the crest rises, and comes down slowly as long as the winner is seen. */
export function shower(motions: Motions, { gold }: Crown, { isUpright, isSmall }: Extent): void {
  for (let nth = 0; nth < (isSmall ? 34 : 60); nth++) {
    const chance = (of: number): number => seed(nth * 13 + of);
    const speck = part("", nth % 3 === 0 ? light(nth % 2 === 1 ? "icyMote icyMoteGold" : "icyMote") : one(GRAINS, nth));
    gold.append(speck);
    const [way, out] = [Math.PI * 2 * chance(1), 90 + 330 * chance(2)];
    const [x, y] = [out * Math.cos(way) * (isUpright ? 0.62 : 1.25), -70 + out * 0.62 * Math.sin(way)];
    const [falls, turns, size, sways] = [190 + 190 * chance(3), (chance(4) - 0.5) * 1400, 0.5 + 0.75 * chance(5), (chance(6) - 0.5) * 60];
    const at = (offset: number, [right, down]: readonly [number, number], turned: number, opacity: number, easing = "linear"): Keyframe => ({ offset, opacity, easing, transform: `translate(${right}px, ${down}px) rotate(${turns * turned}deg) scale(${size})` });
    const isLate = nth % 2 === 0;
    if (isLate) {
      motions.plays(speck, [at(0, [x, y - falls * 0.8], 0, 0), at(0.2, [x + sways * 0.3, y - falls * 0.5], 0.2, 1), at(0.75, [x + sways, y + falls * 0.3], 0.75, 1), at(1, [x + sways, y + falls * 0.7], 1, 0)], AT.breaks + 700 + 1500 * chance(8), 2100 + 700 * chance(7));
    } else {
      motions.plays(speck, [
        at(0, [0, -20], 0, 0, SOFT),
        at(0.1, [x * 0.75, y * 1.1 - 60], 0.1, 1, "cubic-bezier(.2,.6,.5,1)"),
        at(0.28, [x, y - 50], 0.3, 1, "ease-in"),
        at(0.78, [x + sways, y + falls * 0.55], 0.8, 0.95),
        at(1, [x + sways, y + falls], 1, 0)
      ], AT.breaks + 60 + 120 * chance(7), 2900 + 900 * chance(8));
    }
  }
}

/** A few chunks of the ice stay in the air round the crown, and turn there slowly. */
export function float(motions: Motions, { afloat }: Crown, { isSmall }: Extent): void {
  for (let nth = 0; nth < (isSmall ? 6 : 10); nth++) {
    const chance = (of: number): number => seed(nth * 17 + of + 3);
    const [from, width] = isSmall ? [90, 110] : [230, 190];
    const [x, y] = [(nth % 2 === 1 ? 1 : -1) * (from + width * chance(1)), -190 + 300 * chance(2)];
    const [size, turn] = [0.2 + 0.3 * chance(3), (chance(4) - 0.5) * 90];
    const swaying = part("", one(CHUNKS, nth * 3));
    const chunk = part("", swaying);
    afloat.append(chunk);
    motions.plays(chunk, [{ transform: `translate(0, -40px) scale(${size * 0.4}) rotate(${turn * 5}deg)`, opacity: 0 }, { opacity: 1, offset: 0.2 }, { transform: `translate(${x}px, ${y}px) scale(${size}) rotate(${turn}deg)`, opacity: 1 }], AT.breaks + 40, 1100 + 300 * chance(5), { easing: "cubic-bezier(.1,.75,.25,1)" });
    motions.lives(swaying, [{ transform: "translateY(-13px) rotate(-10deg)" }, { transform: "translateY(13px) rotate(12deg)" }], 2300 + 900 * chance(6), { direction: "alternate", easing: "ease-in-out", iterationStart: chance(7) });
  }
}
