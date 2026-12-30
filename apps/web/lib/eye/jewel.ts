import { crystalMoves, forever, once, timed as timedFrames } from "../crystal/motion";
import { easeOut, lidsNow, liveLids, moveLids, setLids, SHUT, sightOf, type LidStep, type Sight } from "./lids";
import type { Timed } from "./moment";
import { box, eyePiece, type Point } from "./pieces";

/**
 * The button of Crystal Eye, a jewel that lives. `wait`: its lids are shut, with embers in its stones. `may`: it has opened
 * and looks about. `armed`: its iris is light, and follows what is pointed at. `spent`: shut and cold until the next round.
 */
export type JewelState = "wait" | "may" | "armed" | "spent";

/** How large its eye is, in pixels of the table; its pictures were drawn at 44, and its light for an eye of another size. */
const SIZE = 40;
const OF_JEWEL = SIZE / 44;
const OF_LIGHT = (SIZE / 58) * (0.345 / 0.4);

const LIFE_MS = 6200;
const BLINKS: readonly LidStep[] = [[0, 1], [980, 1], [1050, SHUT], [1160, 1], [3990, 1], [4060, SHUT], [4180, 1], [4260, SHUT], [4380, 1], [LIFE_MS, 1]];
/** To the side and up, both from -1 to 1. */
const GLANCES: readonly (readonly [at: number, side: number, up: number])[] = [
  [0, 0, 0], [900, 0, 0], [1040, -0.85, 0.5], [1900, -0.85, 0.5], [2020, 0.1, 0.95], [2900, 0.1, 0.95], [3040, 0.9, 0.4], [3900, 0.9, 0.4], [4080, 0, 0], [LIFE_MS, 0, 0]
];
/** What is so far away or farther it looks at as far as it can. */
const FAR = 160;

const looking = (side: number, up: number): string => `translate(${(side * 8).toFixed(2)}px, ${(-up * 4).toFixed(2)}px) scaleX(${(1 - 0.12 * Math.abs(side)).toFixed(3)})`;

function lookingAt([x, y]: Point): string {
  const far = Math.hypot(x, y) || 1;
  const part = Math.min(1, far / FAR) / far;
  return looking(x * part, -y * part);
}

export interface Jewel {
  readonly node: HTMLElement;
  readonly go: (next: JewelState) => void;
  /** The way from its middle to what is pointed at, in pixels of the table. */
  readonly lookAt: (way: Point) => void;
  readonly end: () => void;
}

/** It has opened, and looks about until something happens. */
const looksAbout = (sight: Sight, look: Element): readonly (Animation | undefined)[] => [
  ...liveLids(sight, BLINKS),
  forever(look, GLANCES.map(([at, side, up]) => ({ offset: at / LIFE_MS, transform: looking(side, up) })), LIFE_MS)
];

/** The lids go from where they are: `from`, as `lidsNow` says it. */
function lidsGo(sight: Sight, from: number, isOpening: boolean): readonly (Animation | undefined)[] {
  const live: (Animation | undefined)[] = [];
  const timed: Timed = (element, frames) => void live.push(timedFrames(element, frames));
  if (Math.abs(from - (isOpening ? 1 : SHUT)) > 0.02) moveLids(timed, sight, isOpening ? [[0, from], [70, from], [330, 1, easeOut]] : [[0, from], [150, SHUT]]);
  return live;
}

const isOpen = (state: JewelState): boolean => state === "may" || state === "armed";

/** A wave of light goes out from it. */
const waves = (wave: Element): void => void once(wave, [{ transform: "scale(.35)", opacity: 0.95 }, { transform: "scale(1.5)", opacity: 0 }], 620, { easing: "ease-out" });
/** With one it opens, and is taken up; not when it is only put away again. */
const hasWave = (was: JewelState, state: JewelState): boolean => isOpen(state) && was !== "armed";

export function eyeJewel(): Jewel {
  const look = box("eyeLook", eyePiece("iris", 0, OF_JEWEL), box("eyeFire", eyePiece("core", 0, OF_LIGHT)));
  const sight = sightOf(SIZE, [eyePiece("ball", 0, OF_JEWEL), look]);
  const wave = box("eyeWave");
  const node = box("eyeJewel", box("eyeGlow"), wave, box("eyeBase", eyePiece("jewel", 0, OF_JEWEL)), box("eyeLit", eyePiece("lit", 0, OF_JEWEL)), sight.node);
  let state: JewelState = "wait";
  let live: readonly (Animation | undefined)[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  node.dataset.state = state;
  setLids(sight, SHUT);

  const stops = (): void => {
    clearTimeout(timer);
    for (const motion of live) motion?.cancel();
    live = [];
  };
  const lives = (): void => {
    stops();
    live = looksAbout(sight, look);
  };
  const moves = (was: JewelState, from: number): void => {
    live = lidsGo(sight, from, isOpen(state));
    if (state === "may") timer = setTimeout(lives, was === "armed" ? 60 : 420);
    if (hasWave(was, state)) waves(wave);
  };

  return {
    node,
    go: (next) => {
      const was = state;
      const from = lidsNow(sight);
      stops();
      state = next;
      node.dataset.state = next;
      look.style.transform = "";
      setLids(sight, isOpen(next) ? 1 : SHUT);
      if (crystalMoves()) moves(was, from);
    },
    lookAt: (way) => {
      if (state === "armed") look.style.transform = lookingAt(way);
    },
    end: stops
  };
}
