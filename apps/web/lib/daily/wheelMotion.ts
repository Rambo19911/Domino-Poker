import { WHEEL_FIELDS, WHEEL_RING, type WheelStop } from "@domino-poker/shared";

import type { EffectName } from "../audio/effectFiles";
import type { WheelPhase } from "./wheelView";

/** How far the wheel and its ring are turned, in degrees clockwise. At 0 the first field lies under the pointer. */
export interface WheelAngles {
  readonly wheel: number;
  readonly ring: number;
}

export const AT_REST: WheelAngles = { wheel: 0, ring: 0 };

/** One turn, of the wheel or of its ring. */
export interface WheelTurn {
  readonly ring: boolean;
  readonly from: number;
  readonly to: number;
  readonly ms: number;
}

/** A part of a spin; the next one begins `ms` later. */
export interface SpinStep {
  readonly phase: Extract<WheelPhase, { kind: "turning" | "respin" | "ringOpens" }>;
  readonly ms: number;
  /** Where the wheel and the ring stand when the step is over. */
  readonly angles: WheelAngles;
  readonly turn?: WheelTurn;
  /** Heard as the step begins. */
  readonly sound?: EffectName;
}

const WHEEL = { fields: WHEEL_FIELDS.length, turns: 5, ms: 4_600 };
const RING = { fields: WHEEL_RING.length, turns: 4, ms: 4_200 };

export const degreesOfField = (ring: boolean): number => 360 / (ring ? RING : WHEEL).fields;

/** How far from the middle of its field a turn ends at most, as a part of the field: nobody doubts which one it is. */
const OFF_MIDDLE = 0.3;

/** It stands on the arrows before it turns again, and on 0-0 before the ring opens. */
const RESPIN_MS = 1_100;
const ON_RING_FIELD_MS = 700;
/** The ring grows (`wheelRingIn` in daily-wheel.css) and waits. */
const RING_OPENS_MS = 500 + 900;

/** `random`: 0 to 1, where in its field it ends. */
export function turnTo(stop: WheelStop, from: number, random: () => number): WheelTurn {
  const ring = "ring" in stop;
  const { turns, ms } = ring ? RING : WHEEL;
  const every = degreesOfField(ring);
  const end = -("ring" in stop ? stop.ring : stop.sector) * every + (random() * 2 - 1) * OFF_MIDDLE * every;
  return { ring, from, to: from + 360 * turns + modulo(end - from, 360), ms };
}

function modulo(value: number, by: number): number {
  return ((value % by) + by) % by;
}

/** The part of the way that is done after the part `t` of the time: quick off the mark, then braked to nothing. */
function brake(t: number): number {
  const START = 0.06;
  const SPEED = 3.4;
  const started = (START * SPEED) / 2;
  return t < START ? (started * t * t) / (START * START) : 1 - (1 - started) * ((1 - t) / (1 - START)) ** 3.1;
}

/** The angle so many milliseconds after the turn began. */
export function angleAt({ from, to, ms }: WheelTurn, elapsed: number): number {
  return from + (to - from) * brake(Math.min(1, Math.max(0, elapsed / ms)));
}

/** How far a turn has come since the last border between two fields passed the pointer, in degrees. */
const sinceBorder = (angle: number, every: number): number => modulo(angle + every / 2, every);

/** How far the pointer is pushed aside, in degrees. A peg stands on each border of the wheel; the ring has none, and moves it a little. */
export function pointerPush({ ring }: WheelTurn, angle: number): number {
  const every = degreesOfField(ring);
  const since = sinceBorder(angle, every);
  if (ring) return 8 * Math.max(0, 1 - since / 6);
  return 20 * Math.max(0, 1 - since / 4, 1 - (every - since) / 5);
}

/** Pegs closer than this are heard as one noise: 15 a second. */
const APART_MS = 1_000 / 15;

/** When a border that passes the pointer is heard, in milliseconds from the start: every second one while they are fast. */
export function heardPegs(turn: WheelTurn): readonly number[] {
  const every = degreesOfField(turn.ring);
  const passedAt = (at: number): number => Math.floor((angleAt(turn, at) + every / 2) / every);
  const heard: number[] = [];
  let last = { at: -Infinity, heard: false };
  for (let at = 1; at <= turn.ms; at += 1) {
    if (passedAt(at) === passedAt(at - 1)) continue;
    last = { at, heard: !last.heard || at - last.at >= APART_MS };
    if (last.heard) heard.push(at);
  }
  return heard;
}

/** What is seen and heard of a spin, up to its last stop. */
export function spinSteps(stops: readonly WheelStop[], from: WheelAngles, random: () => number): readonly SpinStep[] {
  const steps: SpinStep[] = [];
  let angles = from;
  const stand = (phase: SpinStep["phase"], ms: number, sound?: EffectName): void => void steps.push({ phase, ms, angles, ...(sound && { sound }) });
  const turn = (phase: SpinStep["phase"], stop: WheelStop): void => {
    const part = "ring" in stop ? "ring" : "wheel";
    const turning = turnTo(stop, angles[part], random);
    angles = { ...angles, [part]: turning.to };
    steps.push({ phase, ms: turning.ms, angles, turn: turning });
  };

  for (const stop of stops) {
    if ("sector" in stop) {
      turn({ kind: "turning" }, stop);
      const { kind } = WHEEL_FIELDS[stop.sector]!;
      if (kind === "respin") stand({ kind: "respin" }, RESPIN_MS, "wheelPrize");
      if (kind === "ring") {
        stand({ kind: "turning", at: { ring: false, field: stop.sector } }, ON_RING_FIELD_MS);
        stand({ kind: "ringOpens" }, RING_OPENS_MS, "wheelRing");
      }
    } else {
      // A golden spin has no wheel before the ring.
      turn(steps.length > 0 ? { kind: "ringOpens" } : { kind: "turning", at: { ring: true, field: null } }, stop);
    }
  }
  return steps;
}
