import { CREST_HOLOGRAM_SHEET } from "../store/shopArt";
import { forever, goesWith, once, twin } from "./motion";
import type { Piece, Sheet } from "./sheet";

/**
 * Crest Hologram: a foot of gold and crystal stands on the medallion of a table, light comes out of it, and in the light hangs
 * the crest of a team, its field, frame and figure one behind the other. All of it is counted from the middle of the medallion,
 * in pixels of one that is 450 wide.
 */

export const SHEET: Sheet = { src: CREST_HOLOGRAM_SHEET, size: [924, 1615], unit: 2 };

/** `whole`: the size of the picture the piece was cut from. It lies about the middle of that. */
const aboutMiddle = (whole: readonly [width: number, height: number], [x, y, width, height, left, top]: Piece): Piece => [x, y, width, height, left - whole[0] / 2, top - whole[1] / 2];
/** The ring of stones round the medallion. */
export const SETTING = aboutMiddle([912, 912], [2, 2, 902, 902, 5, 5]);
export const FOOT = aboutMiddle([328, 288], [167, 906, 324, 276, 2, 10]);
/** The foot with its light on. */
export const LIT = aboutMiddle([328, 288], [493, 906, 324, 276, 2, 10]);
export const RAYS = [aboutMiddle([290, 290], [177, 1377, 199, 234, 44, 49]), aboutMiddle([290, 290], [2, 1377, 173, 236, 58, 47])] as const;
/** Its lower half is its upper one again: after `DUST_STEP` it looks as it did. */
export const DUST = aboutMiddle([180, 480], [2, 906, 163, 469, 9, 7]);
const DUST_STEP = 240;

/** What the crest is drawn with, from behind to the front: how far before (+) or behind (-) its frame each lies. The dark ones are the thickness of the one before them. */
export const DEPTH = [
  { part: "laurel", z: -14, isSide: true },
  { part: "laurel", z: -9, isSide: false },
  { part: "field", z: -25, isSide: false },
  { part: "frame", z: -7, isSide: true },
  { part: "frame", z: -3.5, isSide: true },
  { part: "frame", z: 0, isSide: false },
  { part: "figure", z: 20, isSide: true },
  { part: "figure", z: 24, isSide: true },
  { part: "figure", z: 28, isSide: false }
] as const;

/** When what begins as the table opens, in ms: the foot lights up at once, light stands out of it, the crest builds itself line by line and stands whole, and the light grows calm. Its sound is made to these. */
const AT = { light: 180, builds: 260, stands: 1160, calm: 1700 } as const;
/** How high the window is in which the crest builds itself, and in how many lines. */
const [HIGH, LINES] = [330, 45];
const SWAY = 12;
const ROUND_MS = 14_000;
const FLARE_MS = 720;
const TURN_MS = 2100;

type Motions = readonly (Animation | undefined)[];
const to = (name: string, from: number | string, till: number | string): Keyframe[] => [from, till].map((value) => ({ [name]: value }));
const BACK_AND_FORTH = { direction: "alternate", easing: "ease-in-out" } as const;

/** All that goes on without end while it stands. */
export function hover(root: HTMLElement): Motions {
  const move = (selector: string, frames: Keyframe[], ms: number, more?: KeyframeAnimationOptions): Motions => [...root.querySelectorAll(selector)].map((element) => forever(element, frames, ms, more));
  const swing = (way: 1 | -1, dim: number, bright: number): Keyframe[] => [
    { transform: `rotate(${-2.6 * way}deg) scaleX(.94)`, opacity: dim },
    { transform: `rotate(${2.6 * way}deg) scaleX(1.08)`, opacity: bright }
  ];
  return [
    ...move(".holoSpin", to("transform", `rotateY(${-SWAY}deg)`, `rotateY(${SWAY}deg)`), 3800, BACK_AND_FORTH),
    ...move(".holoBuilt", to("translate", "0 3px", "0 -3px"), 3100, BACK_AND_FORTH),
    ...move(".holoFine", to("transform", "translateY(0)", "translateY(-120px)"), 9000),
    ...move(".holoBand", [{ transform: `translateY(${HIGH}px)` }, { transform: "translateY(-60px)", offset: 0.55 }, { transform: "translateY(-60px)" }], 7000),
    ...move(".holoRays:first-of-type", swing(1, 0.45, 1), 5300, BACK_AND_FORTH),
    ...move(".holoRays:last-of-type", swing(-1, 1, 0.4), 4300, BACK_AND_FORTH),
    ...move(".holoSpecks", to("transform", "translateY(0)", `translateY(${-DUST_STEP}px)`), 15_000),
    // A window goes round the ring, and the lit stones in it go the other way, and so stand still.
    ...goRound(root.querySelector(".holoRun")!, (element, frames) => forever(element, frames, ROUND_MS))
  ];
}

function goRound(run: Element, move: (element: Element, frames: Keyframe[]) => Animation | undefined): Motions {
  return [move(run, to("transform", "rotate(0deg)", "rotate(360deg)")), move(run.firstElementChild!, to("transform", "rotate(0deg)", "rotate(-360deg)"))];
}

/** The table opens: the foot lights up, the crest builds itself line by line from below, and the light grows calm. */
export function build(root: HTMLElement): Motions {
  const play = (selector: string, frames: Keyframe[], ms: number, more?: KeyframeAnimationOptions): Animation | undefined => {
    const element = root.querySelector(selector);
    return element === null ? undefined : once(element, frames, ms, { fill: "backwards", ...more });
  };
  const line = { delay: AT.builds, easing: `steps(${LINES}, end)` };
  const buildMs = AT.stands - AT.builds;
  shine(root, [{ opacity: 0 }, { opacity: 1, offset: 0.16 }, { opacity: 1, offset: 0.62 }, { opacity: 0 }], AT.calm);
  runRound(root);
  return [
    play(".holoFoot", to("opacity", 0.2, 1), 260),
    play(".holoSetting", to("opacity", 0, 1), 420),
    play(".holoCone", [{ opacity: 0, transform: "scaleY(.05)" }, { opacity: 1, transform: "none" }], 420, { delay: AT.light, easing: "cubic-bezier(.2,.8,.3,1)" }),
    // The window rises, and the crest in it goes the other way, and so stands still.
    play(".holoWindow", to("transform", `translateY(${HIGH}px)`, "none"), buildMs, line),
    play(".holoBuilt", to("transform", `translateY(${-HIGH}px)`, "none"), buildMs, line),
    play(".holoEdge", [{ transform: `translateY(${HIGH}px)`, opacity: 1 }, { transform: "translateY(12px)", opacity: 1, offset: 0.94 }, { transform: "none", opacity: 0 }], buildMs, line),
    play(".holoSpecks", to("opacity", 0, 1), 900, { delay: 700 })
  ];
}

/** A trick is won: the light flares up for a moment, and runs once round the ring. */
export function flare(root: HTMLElement): void {
  shine(root, [{ opacity: 0 }, { opacity: 1, offset: 0.22 }, { opacity: 0 }], FLARE_MS);
  once(root.querySelector(".holoFlash")!, [{ opacity: 0, transform: "scale(.6)" }, { opacity: 0.85, offset: 0.25 }, { opacity: 0, transform: "scale(1.15)" }], FLARE_MS, { easing: "ease-out" });
  runRound(root);
}

/** A round is over: the crest turns once about itself. */
export function turnRound(root: HTMLElement): void {
  const turning = root.querySelector(".holoTurn");
  if (turning !== null) once(turning, to("transform", "rotateY(0deg)", "rotateY(360deg)"), TURN_MS, { easing: "cubic-bezier(.42,0,.40,1)" });
  shine(root, [{ opacity: 0 }, { opacity: 0.8, offset: 0.3 }, { opacity: 0 }], TURN_MS);
}

/** The foot lights up. Each time as an element of its own, as one light may begin before the last is over: two motions of one thing the graphics card takes neither of. */
function shine(root: HTMLElement, frames: Keyframe[], ms: number): void {
  const lit = twin(root.querySelector(".holoLit")!);
  goesWith(lit, once(lit, frames, ms, { easing: "ease-out" }));
}

/** A light runs once round the ring of stones, ahead of the one that always goes there. */
function runRound(root: HTMLElement): void {
  const run = twin(root.querySelector(".holoRun")!);
  goRound(run, (element, frames) => once(element, frames, 1100, { easing: "ease-in-out" }));
  goesWith(run, once(run, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], 1100));
}
