import type { CSSProperties } from "react";

import { LIVING_FRAME_PIECES } from "../store/shopArt";
import { forever, seed, timed, type TimedFrame } from "./motion";
import { partStyle, type Cut, type Piece, type Sheet } from "./sheet";

/**
 * Living Frame: a ring of gold with fourteen crystals on it. A length here is in pixels of a frame 164 wide, as it is at a
 * computer's table; what is drawn is said in parts of the frame.
 */

const SHEET: Sheet = { src: LIVING_FRAME_PIECES, size: [884, 529], unit: 2.5 };
const WIDE = 164;

/** A piece where it lay in a picture `side` pixels wide and high, whose middle is so far under the upper edge of the frame, and halfway along it. */
const placed = ([x, y, width, height, left, top]: Piece, side: number, down = WIDE / 2): CSSProperties =>
  partStyle(SHEET, [x, y, width, height, left + (WIDE / 2) * SHEET.unit - side / 2, top + down * SHEET.unit - side / 2], WIDE);

export const RING = placed([2, 2, 354, 355, 40, 41], 435);
const CALM: readonly Piece[] = [
  [680, 359, 50, 73, 30, 17], [422, 456, 42, 58, 34, 32], [136, 456, 50, 70, 30, 20], [276, 456, 42, 59, 34, 31], [628, 359, 50, 74, 30, 16],
  [320, 456, 42, 59, 34, 31], [785, 359, 50, 71, 30, 19], [466, 456, 42, 58, 34, 32], [188, 456, 51, 70, 29, 20], [644, 456, 42, 57, 34, 33],
  [732, 359, 51, 73, 29, 17], [688, 456, 42, 56, 34, 34], [2, 456, 51, 71, 29, 19], [510, 456, 42, 58, 34, 32]
];
/** With their light on, and the glow of it round them. */
const LIT: readonly Piece[] = [
  [479, 2, 72, 98, 36, 22], [298, 359, 64, 83, 40, 37], [627, 2, 73, 95, 36, 24], [165, 359, 64, 84, 40, 35], [405, 2, 72, 99, 36, 20],
  [231, 359, 65, 84, 39, 35], [702, 2, 72, 95, 35, 24], [364, 359, 64, 82, 39, 37], [776, 2, 72, 95, 35, 25], [430, 359, 64, 82, 39, 38],
  [553, 2, 72, 96, 35, 24], [562, 359, 64, 80, 39, 40], [2, 359, 73, 95, 35, 25], [496, 359, 64, 82, 40, 38]
];
/** From the middle of the frame to the foot of a crystal. */
const FOOT = 54.7;
/** Each as it stands at the top of the ring, and what brings it to its own place. It turns there about its foot, out of which it grows. */
export const CRYSTALS = CALM.map((calm, nth) => {
  const turn = ((nth + 0.5) * 360) / CALM.length;
  const [x, y] = [Math.sin((turn * Math.PI) / 180), 1 - Math.cos((turn * Math.PI) / 180)].map((part) => `${((100 * FOOT * part) / WIDE).toFixed(2)}%`);
  return { calm: placed(calm, 110, 14.8), lit: placed(LIT[nth]!, 144, 14.8), place: { translate: `${x} ${y}`, rotate: `${turn.toFixed(2)}deg` } };
});

const SPLINTERS: readonly Cut[] = [
  [126, 359, 37, 90], [241, 456, 33, 65], [77, 359, 47, 91], [55, 456, 79, 71], [554, 456, 88, 58],
  [732, 456, 56, 53], [364, 456, 56, 59], [358, 2, 45, 101]
];
/** On each of the two paths. */
const ON_PATH = 5;
/** Splinters on their path, from its middle: `out` is how far from there, and `from` which of all they begin with. */
const onPath = (out: number, from: number) =>
  Array.from({ length: ON_PATH }, (_, nth) => {
    const chance = (of: number): number => seed(nth * of + from);
    const [x, y, width, height] = SPLINTERS[(nth + from) % SPLINTERS.length]!;
    // In parts of the splinter itself.
    const at = (-100 * out * (0.95 + 0.1 * chance(3)) * SHEET.unit) / height;
    return {
      ...placed([x, y, width, height, -width / 2, -height / 2], 0),
      transform: `rotate(${(((nth + 0.55 * chance(1)) / ON_PATH) * 360).toFixed(1)}deg) translateY(${at.toFixed(1)}%) rotate(${(360 * chance(5)).toFixed(1)}deg) scale(${(0.42 + 0.3 * chance(7)).toFixed(3)})`
    };
  });

/** The two paths, each a circle that leans: one goes round behind the face, and one before it. */
export const PATHS = {
  behind: { lean: "rotate(-24deg) scaleY(0.9)", splinters: onPath(77, 0), circle: { degrees: -360, ms: 23_000 } },
  before: { lean: "rotate(28deg) scaleY(0.82)", splinters: onPath(76, 4), circle: { degrees: 360, ms: 31_000 } }
} as const;

const BREATH_MS = 5200;
const LIGHT_MS = 9000;
const PULSE_MS = 2200;
/** From one player's frame to the next. */
const NEXT_MS = 2100;
const WAVE = { next: 52, lasts: 420 } as const;

type Motion = readonly (Animation | undefined)[];

export const circle = (path: Element, { degrees, ms }: { readonly degrees: number; readonly ms: number }): Motion => [
  forever(path, [{ transform: "rotate(0deg)" }, { transform: `rotate(${degrees}deg)` }], ms)
];

/** Something of every crystal, one after the other. */
const each = (frame: HTMLElement, part: string, move: (element: HTMLElement, nth: number) => Animation | undefined): Motion => [...frame.querySelectorAll<HTMLElement>(part)].map(move);
/** Under way already as it is first seen, and once round the frame in one round of its own. */
const underWay = (nth: number, ms: number): number => (nth / CRYSTALS.length - 1) * ms;

/** What it does without end: its crystals breathe one after another, and against the breath a light goes round in them. */
export function live(frame: HTMLElement): Motion {
  const late = -NEXT_MS * [...document.querySelectorAll(".livingFrame")].indexOf(frame);
  return [
    ...each(frame, ".livingBreath", (crystal, nth) =>
      forever(crystal, [{ transform: "scale(1, 0.93)" }, { transform: "scale(1.03, 1.09)" }], BREATH_MS / 2, { direction: "alternate", easing: "ease-in-out", delay: late - (nth * BREATH_MS) / CRYSTALS.length })
    ),
    ...each(frame, ".livingGlint", (light, nth) => forever(light, [{ opacity: 0 }, { opacity: 1, offset: 0.07 }, { opacity: 0, offset: 0.22 }, { opacity: 0 }], LIGHT_MS, { delay: late + underWay(nth, LIGHT_MS) }))
  ];
}

/** Its player has the turn: the light in the crystals pulses round the frame. */
export const glow = (frame: HTMLElement): Motion =>
  each(frame, ".livingLight i", (light, nth) => forever(light, [{ opacity: 1 }, { opacity: 0.45 }], PULSE_MS / 2, { direction: "alternate", easing: "ease-in-out", delay: underWay(nth, PULSE_MS) }));

/**
 * A trick won: a wave runs once round the crystals, and each flashes as it rises. All of them begin and end together, though
 * each moves in its own time: at every end the page has work to do.
 */
export function wave(frame: HTMLElement): Motion {
  const all = (CRYSTALS.length - 1) * WAVE.next + WAVE.lasts;
  /** The rest, the height and the rest again of the crystal that is `nth` in the wave. */
  const rising = (nth: number, rest: Keyframe, height: Keyframe): readonly TimedFrame[] => {
    const at = nth * WAVE.next;
    return [{ at: 0, ...rest }, { at, ...rest, easing: "ease-in-out" }, { at: at + 0.35 * WAVE.lasts, ...height, easing: "ease-in-out" }, { at: at + WAVE.lasts, ...rest }, { at: all, ...rest }];
  };
  return [
    ...each(frame, ".livingCrystal", (crystal, nth) => timed(crystal, rising(nth, { transform: "scale(1)" }, { transform: "scale(1.1, 1.3)" }))),
    ...each(frame, ".livingFlash", (light, nth) => timed(light, rising(nth, { opacity: 0 }, { opacity: 1 })))
  ];
}
