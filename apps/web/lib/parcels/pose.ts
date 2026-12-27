import { clamp, ease, overshoot, part, ring } from "./curves";
import { WRAPPINGS } from "./wrappings";
import type { ParcelKind } from "./parcelKind";

/** How a parcel holds itself. Ways are in parts of its picture's side, turns in radians. */
export interface Pose {
  readonly x: number;
  readonly y: number;
  readonly turn: number;
  readonly wide: number;
  readonly tall: number;
  /** How far the lid is lifted, and how it leans. */
  readonly lid: number;
  readonly tilt: number;
  /** The bow swings after the box, not with it. */
  readonly bow: number;
  /** The light that falls out of the crack, 0 to 1. */
  readonly leak: number;
}

export const REST: Pose = { x: 0, y: 0, turn: 0, wide: 1, tall: 1, lid: 0, tilt: 0, bow: 0, leak: 0 };

const { sin, cos, exp, abs, max, min, PI } = Math;

/** What it gains in height it loses in width. */
const stretched = (tall: number, rest: Partial<Pose> = {}): Pose => ({ ...REST, ...rest, tall, wide: 2 - tall });

/** One of the ways to stir. All of them end where they began. `side`: -1 or 1, for it goes to either side by turns. */
interface Stir {
  readonly ms: number;
  /** `t`: seconds since it began. */
  readonly pose: (t: number, side: number) => Pose;
}

const CROUCH_S = 0.13;
const LAND_S = 0.47;

/** It crouches, hops and lands softly. */
function hop(t: number, side: number): Pose {
  if (t < CROUCH_S) return stretched(1 - 0.11 * ease(t / CROUCH_S));
  const pose = t < LAND_S ? inTheAir((t - CROUCH_S) / (LAND_S - CROUCH_S), side) : landed(t - LAND_S, side);
  return { ...pose, leak: pose.lid * 13 };
}

const inTheAir = (way: number, side: number): Pose =>
  stretched(1 + 0.05 * (1 - way), {
    y: -0.42 * way * (1 - way),
    turn: side * 0.075 * sin(way * PI),
    lid: 0.05 * max(0, sin(((way - 0.35) / 0.65) * PI)),
    bow: -side * 0.16 * sin(way * PI)
  });

const landed = (t: number, side: number): Pose =>
  stretched(1 - 0.15 * exp(-8 * t) * cos(25 * t), {
    turn: side * 0.055 * ring(t, 19, 5.5),
    lid: 0.055 * exp(-7 * t) * abs(sin(17 * t)),
    bow: side * 0.24 * ring(t, 17, 3.6)
  });

/** Something knocks from inside. */
function knock(t: number, side: number): Pose {
  const strength = t < 0.95 ? sin((t / 0.95) * PI) ** 0.7 : 0;
  const lid = 0.034 * abs(sin(23 * t)) * strength;
  return {
    ...REST,
    turn: side * 0.042 * sin(47 * t) * strength,
    x: side * 0.01 * sin(61 * t) * strength,
    lid,
    tilt: 0.035 * sin(33 * t) * strength,
    bow: -side * 0.13 * sin(39 * t + 1) * strength,
    leak: lid * 15
  };
}

const SHUT_S = 1;

/** The lid opens a crack, looks out and shuts. */
function peek(t: number, side: number): Pose {
  const up = overshoot(clamp(t / 0.3), 1.4) * (1 - part(t, 0.92, SHUT_S) ** 2);
  const shut = max(0, t - SHUT_S);
  const trembles = shut > 0 ? 0.03 * exp(-8 * shut) * abs(sin(19 * shut)) : 0.004 * sin(t * 40) * up;
  const lid = 0.115 * max(0, up) + trembles;
  return stretched(1 + 0.03 * up - 0.07 * ring(shut, 26, 9), {
    lid,
    tilt: side * 0.07 * up,
    bow: side * (0.1 * up + 0.2 * ring(shut, 18, 5)),
    leak: min(1, lid * 9)
  });
}

export const STIRS: readonly Stir[] = [
  { ms: 1_350, pose: hop },
  { ms: 1_150, pose: knock },
  { ms: 1_500, pose: peek }
];

const stirOf = (nth: number): Stir => STIRS[nth % STIRS.length]!;
export const stirLasts = (nth: number): number => stirOf(nth).ms;
/** The pose in the `nth` stir since it came, from 0. */
export const stirPose = (nth: number, ms: number): Pose => stirOf(nth).pose(ms / 1000, nth % 2 === 0 ? 1 : -1);

const DROP_S = 0.34;

/** It drops into its place from above, and lands. */
export function arrivalPose(ms: number): Pose {
  const way = clamp(ms / 1000 / DROP_S);
  if (way < 1) return { ...REST, y: -1.5 * (1 - way) * (1 - way * 0.4), tall: 1.08, wide: 0.93, lid: 0.02 };
  const t = ms / 1000 - DROP_S;
  const lid = 0.05 * exp(-9 * t) * abs(sin(18 * t));
  return stretched(1 - 0.2 * exp(-9 * t) * cos(26 * t), { lid, bow: 0.22 * ring(t, 18, 5), leak: lid * 10 });
}

/** The same pose while the pointer is near, `near` from 0 to 1: the lid lifts and light comes out. */
export function lifted(pose: Pose, near: number, now: number): Pose {
  return {
    ...pose,
    lid: pose.lid + 0.085 * near + 0.006 * near * sin(now / 45),
    tilt: pose.tilt - 0.05 * near,
    bow: pose.bow + 0.07 * near,
    leak: max(pose.leak, 0.85 * near),
    tall: pose.tall + 0.02 * near
  };
}

/** How long it is on its way to where it opens. */
const FALL_MS = 460;
const STEP_MS = 190;

export interface Way {
  /** From its place to where it opens, 0 to 1: to the side, down, and in size. */
  readonly along: number;
  readonly down: number;
  readonly grown: number;
}

/** One that opens in the middle of the window falls there, slowly first and then fast; the small one steps beside its place. */
export function wayTo(kind: ParcelKind, ms: number): Way {
  if (WRAPPINGS[kind].middle === undefined) {
    const along = part(ms, 0, STEP_MS);
    return { along, down: along * along, grown: along };
  }
  const along = part(ms, 0, FALL_MS);
  const down = along * along * (1.35 - 0.35 * along);
  return { along, down, grown: down };
}

/** The same way back into its place, which takes it as long. */
export const settleLasts = (kind: ParcelKind): number => (WRAPPINGS[kind].middle === undefined ? STEP_MS : FALL_MS);
export const wayBack = (kind: ParcelKind, ms: number): Way => wayTo(kind, settleLasts(kind) - ms);
export const settlingPose = (kind: ParcelKind, ms: number): Pose => underWay(kind, wayBack(kind, ms));

const underWay = (kind: ParcelKind, { along, down }: Way): Pose =>
  stretched(1 + 0.1 * down, { turn: (WRAPPINGS[kind].middle === undefined ? 0.06 : 0.16) * sin(along * PI), bow: -0.22 * along });

/** From the press until its lid jumps, which is `bursts` ms after it; null: nobody knows yet when. */
export function openingPose(kind: ParcelKind, ms: number, bursts: number | null = WRAPPINGS[kind].burst): Pose {
  const { middle, burst, draws } = WRAPPINGS[kind];
  const way = wayTo(kind, ms);
  if (way.along < 1) return underWay(kind, way);
  const drawn = bursts === null ? 0 : part(ms, bursts - draws, bursts);
  if (middle !== undefined) return knockingPose(ms - FALL_MS, burst - FALL_MS, drawn, 0.2);
  // It opens at once, and knocks only when it has to wait.
  if (bursts !== burst) return knockingPose(ms - STEP_MS, SMALL_KNOCKS_MS, drawn, 0);
  return stretched(1 - 0.19 * ease(drawn), { leak: drawn });
}

/** The small one knocks its hardest after this long. */
const SMALL_KNOCKS_MS = 580;
/** And one that is called, in its place. The longer this is, the faster it knocks in the end: more than this is a flicker. */
const CALLED_KNOCKS_MS = 800;

/** It was pressed while another one is open: it wants out, and knocks in its place until its turn comes. */
export const calledPose = (ms: number): Pose => knockingPose(ms, CALLED_KNOCKS_MS, 0, 0);

/**
 * It has landed, `lands` hard, and knocks from inside, faster and faster until `lasts` ms have gone by and then as fast
 * as it is. At last it draws itself together, `drawn` from 0 to 1.
 */
function knockingPose(ms: number, lasts: number, drawn: number, lands: number): Pose {
  const t = ms / 1000;
  const fastest = lasts / 1000;
  const way = part(ms, 0, lasts);
  const strength = 0.25 + 0.95 * way;
  const beat = (from: number, faster: number): number => 2 * PI * (from * t + faster * (t < fastest ? t * t : fastest * (2 * t - fastest)));
  return stretched(1 - 0.05 * way - 0.13 * ease(drawn) - lands * exp(-10 * t) * cos(24 * t), {
    turn: 0.038 * strength * sin(beat(6, 9)),
    lid: (0.012 + 0.05 * way) * abs(sin(beat(4, 7))),
    tilt: 0.04 * strength * sin(beat(5, 8)),
    bow: -0.13 * strength * sin(beat(6, 9) + 1),
    leak: clamp(0.25 + way * 1.1)
  });
}

/** Once the lid has jumped; `gone`: how far it has faded, 0 to 1. */
export function openPose(ms: number, gone: number): Pose {
  const t = ms / 1000;
  const tall = ms < 60 ? 0.83 + (0.37 * ms) / 60 : 1 + 0.2 * exp(-8 * t) * cos(24 * t);
  return stretched(tall, { leak: (0.45 + 0.55 * exp(-t * 2)) * (1 - gone), bow: 0.35 * ring(t, 15, 3) });
}
