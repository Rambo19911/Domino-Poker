import { ease, part } from "../../parcels/curves";

/**
 * The scene of a team that is founded, by its time alone, in seconds: what is seen at a moment depends on nothing before it.
 * So it can be entered anywhere, and is where its sound is after a pause.
 */

/** The gold begins to flow, the crest is struck, its parts so much after one another, it lands, its name comes, and all is over. The blows are those of `team_founded.mp3`. */
export const MOMENTS = { flows: 0.55, strike: 1.45, step: 0.08, lands: 2.6, name: 3.05, end: 4 } as const;
const { flows, strike, lands } = MOMENTS;

export const mix = (from: number, to: number, way: number): number => from + (to - from) * way;
/** How far the time is between two moments, slowly at both ends. */
export const soft = (time: number, from: number, to: number): number => ease(part(time, from, to));
/** Nothing before the moment, all of it at the moment, and then less and less: a third is left after `calm`. */
export const since = (time: number, moment: number, calm: number): number => (time < moment ? 0 : Math.exp((moment - time) / calm));

/** What is still in the purse, 1 to 0. */
export const leftInPurse = (time: number): number => 1 - part(time, 0, 0.82) ** 1.25;

export interface CrestPose {
  /** Over its place, by its own side. */
  readonly up: number;
  /** Round its upright axis, and towards the eye. */
  readonly turn: number;
  readonly lean: number;
  readonly size: number;
}

/** It is thrown up by the blow, turns round once, falls, and bounces a little on the marble. */
export function crestAt(time: number): CrestPose {
  return {
    up: heightAt(time),
    turn: 2 * Math.PI * soft(time, strike + 0.36, 2.52),
    lean: -0.3 * since(time, strike, 0.16) + 0.1 * soft(time, 2.05, 2.3) * (1 - soft(time, 2.4, lands)),
    size: 1 + 0.1 * since(time, strike, 0.07) - 0.03 * since(time, lands, 0.05)
  };
}

function heightAt(time: number): number {
  if (time < strike) return 0;
  if (time >= lands) return 0.022 * Math.abs(Math.sin((time - lands) * 17)) * Math.exp((lands - time) * 11);
  const rises = 0.165 * (1 - (1 - part(time, strike + 0.03, 2.14)) ** 3);
  return rises * (1 - part(time, 2.3, lands) ** 2);
}

/** How much of the outline is full of gold. */
export const filledAt = (time: number): number => part(time, flows + 0.16, 1.38) ** 0.86;

/** The white light over all of it: two in the scene, both short and far apart. */
export const flashAt = (time: number): number => 0.85 * since(time, strike, 0.045) + 0.34 * since(time, lands, 0.05);

/** Of all that is drawn over the page: at the end nothing is, and what is seen is the page. */
export const seenAt = (time: number): number => 1 - soft(time, 3.3, MOMENTS.end);

/** How far the picture is shaken, in thousandths of the crest's side. */
export function shakeAt(time: number): readonly [across: number, down: number] {
  const trembles = time < strike ? 1.6 * part(time, strike - 0.3, strike) : 0;
  const by = 26 * since(time, strike, 0.1) + 13 * since(time, lands, 0.09) + trembles;
  return [by * Math.sin(time * 113), by * Math.cos(time * 91)];
}
