import { forever, type TimedFrame } from "../crystal/motion";
import type { Timed } from "./moment";
import { box } from "./pieces";

/**
 * Lids are never pictures of their own. The eye lies there with its lids shut, and over it a window, as high as they are
 * open, shows what is behind them; what is seen in the window stands still while it opens.
 */

/** Shut lids leave this much of the window. */
export const SHUT = 0.03;

export interface Sight {
  readonly node: HTMLElement;
  readonly lids: HTMLElement;
  readonly inside: HTMLElement;
  readonly rim: HTMLElement;
}

/** The opening between the lids, `wide` and `high` from its middle. */
function almond(wide: number, high: number): string {
  const points = Array.from({ length: 56 }, (_, nth) => {
    const angle = (nth / 28) * Math.PI;
    const up = high * Math.sin(angle) * Math.abs(Math.sin(angle)) ** 0.75;
    return `${(wide + wide * Math.cos(angle)).toFixed(2)} ${(high - up).toFixed(2)}`;
  });
  return `path("M${points.join("L")}Z")`;
}

/** What is seen between the lids. `size`: that of the eye, `high`: half of the opening as a part of it. */
export function sightOf(size: number, seen: readonly HTMLElement[], high = 0.42): Sight {
  const inside = box("eyeInside", box("eyeMiddle", ...seen));
  const lids = box("eyeLids", inside);
  const rim = box("eyeRim");
  const node = box("eyeHole", lids, rim);
  const [wide, tall] = [0.8 * size, high * size];
  const [rimWide, rimTall] = [0.885 * size, (high + 0.125) * size];
  Object.assign(node.style, { left: `${-wide}px`, top: `${-tall}px`, width: `${2 * wide}px`, height: `${2 * tall}px`, clipPath: almond(wide, tall) });
  for (const element of [lids, rim]) Object.assign(element.style, { left: `${wide - rimWide}px`, top: `${tall - rimTall}px`, width: `${2 * rimWide}px`, height: `${2 * rimTall}px` });
  return { node, lids, inside, rim };
}

type Ease = (part: number) => number;
const inOut: Ease = (part) => part * part * (3 - 2 * part);
export const easeOut: Ease = (part) => 1 - (1 - part) ** 3;

/** How far the lids are open at a time of the moment, and how they get there. */
export type LidStep = readonly [at: number, open: number, ease?: Ease];

const STEP_MS = 12;

/** How far open they are at each time worth a frame: what is in the window must stand still, and the reverse of an eased way is not one that a browser can ease. */
function openings(way: readonly LidStep[]): readonly (readonly [at: number, open: number])[] {
  const [first] = way;
  return way.reduce<readonly (readonly [number, number])[]>((all, [until, to, ease = inOut]) => {
    const [from, was] = all.at(-1)!;
    const count = was === to ? 1 : Math.ceil((until - from) / STEP_MS);
    const between = Array.from({ length: Math.max(0, count) }, (_, nth) => {
      const part = (nth + 1) / count;
      return [from + (until - from) * part, was + (to - was) * ease(part)] as const;
    });
    return [...all, ...between];
  }, [[first![0], first![1]]]);
}

/** What each part of it does on that way. */
function lidFrames({ lids, inside, rim }: Sight, way: readonly LidStep[]): readonly (readonly [part: HTMLElement, frames: readonly TimedFrame[]])[] {
  const frames = (heightOf: (open: number) => number): readonly TimedFrame[] => openings(way).map(([at, open]) => ({ at, transform: `scaleY(${heightOf(open).toFixed(4)})` }));
  const window = frames((open) => open);
  return [[lids, window], [rim, window], [inside, frames((open) => 1 / open)]];
}

export function moveLids(timed: Timed, sight: Sight, way: readonly LidStep[]): void {
  for (const [part, frames] of lidFrames(sight, way)) timed(part, frames);
}

/** The same without an end: the way begins again as it is over. */
export function liveLids(sight: Sight, way: readonly LidStep[]): readonly (Animation | undefined)[] {
  const ms = way.at(-1)![0];
  return lidFrames(sight, way).map(([part, frames]) => forever(part, frames.map(({ at, ...frame }) => ({ ...frame, offset: at / ms })), ms));
}

/** Open so far, with nothing moving. */
export function setLids({ lids, inside, rim }: Sight, open: number): void {
  lids.style.transform = rim.style.transform = `scaleY(${open})`;
  inside.style.transform = `scaleY(${1 / open})`;
}

/** How far they are open as they are seen now, also on their way. */
export function lidsNow({ lids }: Sight): number {
  const tall = Number(getComputedStyle(lids).transform.split(",")[3]);
  return Math.min(1, Math.max(SHUT, tall || SHUT));
}
