/**
 * What moves on the background of a screen. The background itself is a still picture (`--bg-*` in
 * `styles/tokens.css`); a picture with motion inside its file is drawn anew whole in every frame. All
 * numbers are units of that picture, which is 1600 wide and 900 high, and seconds.
 */
export interface BackgroundMotion {
  readonly stars: readonly Star[];
  readonly ways: readonly Way[];
  readonly glints: readonly Glint[];
  readonly flares: readonly Flare[];
}

/** A star that twinkles where it is. */
interface Star {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  /** After how long it begins. Until then it is simply there, and so are all the others. */
  readonly waits: number;
}

/** The ways a light may take (`flowA` to `flowH` in `background-motion.css`): it comes from nothing, floats a little and goes, at three places one after another. */
export type Flow = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H";

interface Floating {
  readonly x: number;
  readonly y: number;
  readonly flow: Flow;
  readonly takes: number;
  readonly waits: number;
}

/** A small light that floats. */
export interface Glint extends Floating {
  readonly r: number;
  readonly colour: string;
  readonly halo?: Halo;
}

interface Halo {
  readonly blur: number;
  /** How far round the light it is seen, in widths of the light: there it is cut off. */
  readonly reach: number;
}

/** A large light that floats. */
export interface Flare extends Floating {
  readonly r: number;
  readonly strength: number;
  /** How long each arm of its cross is, if it has one. */
  readonly arm?: number;
}

/** A line of the graph, with dashes that run along it. */
export interface Way {
  readonly colour: string;
  readonly waits: number;
  /** Its corners, and how large the knot is that lies on each: a dash goes under it (`BARE` where there is none). */
  readonly corners: readonly (readonly [x: number, y: number, knot: number])[];
}

/** At a corner without a knot the two pieces reach into each other by so much, or a gap is seen in the dash that goes round it. */
const BARE = -0.33;
const GLOW: Halo = { blur: 4, reach: 0.7 };
const HOT: Halo = { blur: 7, reach: 0.9 };

export const LOBBY_MOTION: BackgroundMotion = {
  stars: [
    { x: 180, y: 70, r: 1.1, waits: 0 },
    { x: 470, y: 150, r: 1.2, waits: 1.3 },
    { x: 820, y: 70, r: 1.1, waits: 0.6 },
    { x: 1210, y: 130, r: 1.2, waits: 2.1 },
    { x: 40, y: 560, r: 1, waits: 1.8 },
    { x: 610, y: 780, r: 1.1, waits: 0.9 },
    { x: 1180, y: 840, r: 1, waits: 2.6 }
  ],
  ways: [
    { colour: "#bffff2", waits: 0, corners: [[185, 690, 0], [390, 545, 3.4], [620, 620, 2.8], [820, 420, 3.8], [1040, 500, 3], [1260, 310, 3.2], [1455, 390, 0]] },
    { colour: "#ffe9b8", waits: 2.5, corners: [[305, 200, 0], [560, 285, 2.8], [790, 170, 2.8], [1030, 265, 3.2], [1275, 175, BARE], [1510, 260, 0]] }
  ],
  glints: [
    { x: 120, y: 200, r: 2.4, colour: "#5effd8", halo: GLOW, flow: "A", takes: 14, waits: 0 },
    { x: 250, y: 640, r: 1.3, colour: "#fff", flow: "C", takes: 19, waits: 3 },
    { x: 360, y: 330, r: 2.9, colour: "#ffd27a", halo: HOT, flow: "E", takes: 12, waits: 6 },
    { x: 470, y: 540, r: 1.6, colour: "#bffff2", flow: "B", takes: 17, waits: 1 },
    { x: 560, y: 180, r: 2.2, colour: "#fff", halo: GLOW, flow: "G", takes: 15, waits: 8 },
    { x: 640, y: 430, r: 1.2, colour: "#5effd8", flow: "D", takes: 20, waits: 2 },
    { x: 720, y: 680, r: 3, colour: "#ffd27a", halo: HOT, flow: "B", takes: 13, waits: 5 },
    { x: 810, y: 300, r: 1.5, colour: "#fff", flow: "F", takes: 18, waits: 11 },
    { x: 880, y: 560, r: 2.3, colour: "#5effd8", halo: GLOW, flow: "A", takes: 13, waits: 4 },
    { x: 960, y: 160, r: 1.4, colour: "#bffff2", flow: "C", takes: 21, waits: 7 },
    { x: 1040, y: 470, r: 2.7, colour: "#fff", halo: HOT, flow: "G", takes: 16, waits: 13 },
    { x: 1130, y: 650, r: 1.3, colour: "#ffd27a", flow: "B", takes: 19, waits: 6 },
    { x: 1210, y: 250, r: 2.5, colour: "#5effd8", halo: GLOW, flow: "G", takes: 15, waits: 9 },
    { x: 1290, y: 540, r: 1.6, colour: "#fff", flow: "D", takes: 17, waits: 2.5 },
    { x: 1370, y: 360, r: 3.1, colour: "#bffff2", halo: HOT, flow: "H", takes: 11, waits: 14 },
    { x: 1460, y: 600, r: 1.4, colour: "#fff", flow: "F", takes: 20, waits: 7.5 },
    { x: 1520, y: 260, r: 2.4, colour: "#ffd27a", halo: GLOW, flow: "A", takes: 14, waits: 3.5 },
    { x: 180, y: 450, r: 1.5, colour: "#5effd8", flow: "C", takes: 22, waits: 12 },
    { x: 430, y: 720, r: 2.6, colour: "#fff", halo: HOT, flow: "D", takes: 14, waits: 5.5 },
    { x: 700, y: 120, r: 1.2, colour: "#ffd27a", flow: "B", takes: 23, waits: 15 },
    { x: 980, y: 700, r: 1.7, colour: "#fff", halo: GLOW, flow: "G", takes: 18, waits: 9.5 },
    { x: 1180, y: 430, r: 1.3, colour: "#bffff2", flow: "D", takes: 21, waits: 16 },
    { x: 1340, y: 700, r: 1.8, colour: "#5effd8", halo: GLOW, flow: "H", takes: 16, waits: 6.5 },
    { x: 540, y: 380, r: 1.3, colour: "#fff", flow: "F", takes: 24, waits: 18 },
    { x: 300, y: 540, r: 1.5, colour: "#bffff2", halo: GLOW, flow: "A", takes: 19, waits: 10 },
    { x: 1080, y: 320, r: 1.4, colour: "#5effd8", flow: "E", takes: 20, waits: 4.5 }
  ],
  flares: [
    { x: 236, y: 290, r: 56, strength: 0.4, arm: 16.8, flow: "D", takes: 23, waits: 0 },
    { x: 1330, y: 214, r: 70, strength: 0.34, arm: 21, flow: "G", takes: 27, waits: 6 },
    { x: 900, y: 360, r: 30, strength: 0.28, flow: "B", takes: 25, waits: 12 }
  ]
};

/** A dash and the gap after it. In one round (`pulseRuns`) the dashes go on by `RUN`. */
export const DASH = [18, 220] as const;
export const RUN = 240;

/** A straight piece of a way, from knot to knot. */
export interface Stretch {
  readonly x: number;
  readonly y: number;
  readonly long: number;
  readonly degrees: number;
  /** How far along the way it begins. */
  readonly from: number;
}

/** A dash can not be bent round a corner by the graphics card, so each straight piece has dashes of its own, seen only there. */
export function stretchesOf({ corners }: Way): readonly Stretch[] {
  let gone = 0;
  return corners.slice(1).map(([toX, toY, toKnot], nth) => {
    const [x, y, knot] = corners[nth]!;
    const [across, down] = [toX - x, toY - y];
    const whole = Math.hypot(across, down);
    const from = gone + knot;
    gone += whole;
    return {
      x: rounded(x + (across / whole) * knot),
      y: rounded(y + (down / whole) * knot),
      long: rounded(whole - knot - toKnot),
      degrees: rounded((Math.atan2(down, across) * 180) / Math.PI),
      from: rounded(from)
    };
  });
}

/** The same on the server and in the browser, whose sines may differ in the last digit. */
const rounded = (value: number): number => Number(value.toFixed(3));
