/** The screens that have a background. */
export type BackgroundScreen = "lobby" | "mp-lobby" | "sp-room" | "mp-room";

/**
 * What moves on the background of a screen in the standard look. The background itself is a still picture
 * (`--bg-*` in `styles/tokens.css`); a picture with motion inside its file is drawn anew whole in every frame.
 * All numbers are units of that picture, which is 1600 wide and 900 high, and seconds.
 */
export interface BackgroundMotion {
  /** The lowest first. */
  readonly pieces: readonly Piece[];
  readonly stars: readonly Star[];
  readonly ways: readonly Way[];
  readonly glints: readonly Glint[];
  readonly flares: readonly Flare[];
  /** How much of the floating lights is seen, where it is not all. */
  readonly glintStrength?: number;
  /** The light of the flares, from its white middle out, and the colour of their crosses. */
  readonly flareLight: readonly [Stop, Stop];
  readonly cross: string;
  /** How bright it all is, where the still picture has a dark layer over everything. */
  readonly bright?: number;
}

/** A picture of its own over the still one: a piece of the whole, as large as `box` says. */
export interface Piece {
  readonly picture: string;
  readonly box: readonly [x: number, y: number, width: number, height: number];
  /** Without it the piece stands still, over one that drifts. */
  readonly drift?: Drift;
}

/** The piece goes away a little, turns a little on the way, and comes back. */
export interface Drift {
  readonly by: readonly [across: number, down: number];
  readonly degrees: number;
  /** The point it turns round. */
  readonly around: readonly [x: number, y: number];
  readonly takes: number;
}

interface Stop {
  readonly at: number;
  readonly colour: string;
  readonly strength: number;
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
  /** Of each layer of it, the lowest first. */
  readonly blurs: readonly number[];
  /** How far round the light it is seen, in widths of the light: there it is cut off. */
  readonly reach: number;
}

/** A large light that floats. */
export interface Flare extends Floating {
  readonly r: number;
  readonly strength: number;
  /** How long and how thick each arm of its cross is, if it has one. */
  readonly arm?: readonly [long: number, thick: number];
  /** How large the small light in its middle is, if it has one. */
  readonly heart?: number;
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

/** Both lobbies have the same things in the same places, each in its own colours. */
function lobbyMotion(look: {
  readonly near: string;
  readonly warm: string;
  readonly far: string;
  readonly dashes: readonly [string, string];
  readonly flares: readonly [number, number, number];
  readonly flareLight: BackgroundMotion["flareLight"];
}): BackgroundMotion {
  const { near, warm, far, dashes, flares, flareLight } = look;
  const GLOW: Halo = { blurs: [4], reach: 0.7 };
  const HOT: Halo = { blurs: [7], reach: 0.9 };
  return {
    pieces: [],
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
      { colour: dashes[0], waits: 0, corners: [[185, 690, 0], [390, 545, 3.4], [620, 620, 2.8], [820, 420, 3.8], [1040, 500, 3], [1260, 310, 3.2], [1455, 390, 0]] },
      { colour: dashes[1], waits: 2.5, corners: [[305, 200, 0], [560, 285, 2.8], [790, 170, 2.8], [1030, 265, 3.2], [1275, 175, BARE], [1510, 260, 0]] }
    ],
    glints: [
      { x: 120, y: 200, r: 2.4, colour: near, halo: GLOW, flow: "A", takes: 14, waits: 0 },
      { x: 250, y: 640, r: 1.3, colour: "#fff", flow: "C", takes: 19, waits: 3 },
      { x: 360, y: 330, r: 2.9, colour: warm, halo: HOT, flow: "E", takes: 12, waits: 6 },
      { x: 470, y: 540, r: 1.6, colour: far, flow: "B", takes: 17, waits: 1 },
      { x: 560, y: 180, r: 2.2, colour: "#fff", halo: GLOW, flow: "G", takes: 15, waits: 8 },
      { x: 640, y: 430, r: 1.2, colour: near, flow: "D", takes: 20, waits: 2 },
      { x: 720, y: 680, r: 3, colour: warm, halo: HOT, flow: "B", takes: 13, waits: 5 },
      { x: 810, y: 300, r: 1.5, colour: "#fff", flow: "F", takes: 18, waits: 11 },
      { x: 880, y: 560, r: 2.3, colour: near, halo: GLOW, flow: "A", takes: 13, waits: 4 },
      { x: 960, y: 160, r: 1.4, colour: far, flow: "C", takes: 21, waits: 7 },
      { x: 1040, y: 470, r: 2.7, colour: "#fff", halo: HOT, flow: "G", takes: 16, waits: 13 },
      { x: 1130, y: 650, r: 1.3, colour: warm, flow: "B", takes: 19, waits: 6 },
      { x: 1210, y: 250, r: 2.5, colour: near, halo: GLOW, flow: "G", takes: 15, waits: 9 },
      { x: 1290, y: 540, r: 1.6, colour: "#fff", flow: "D", takes: 17, waits: 2.5 },
      { x: 1370, y: 360, r: 3.1, colour: far, halo: HOT, flow: "H", takes: 11, waits: 14 },
      { x: 1460, y: 600, r: 1.4, colour: "#fff", flow: "F", takes: 20, waits: 7.5 },
      { x: 1520, y: 260, r: 2.4, colour: warm, halo: GLOW, flow: "A", takes: 14, waits: 3.5 },
      { x: 180, y: 450, r: 1.5, colour: near, flow: "C", takes: 22, waits: 12 },
      { x: 430, y: 720, r: 2.6, colour: "#fff", halo: HOT, flow: "D", takes: 14, waits: 5.5 },
      { x: 700, y: 120, r: 1.2, colour: warm, flow: "B", takes: 23, waits: 15 },
      { x: 980, y: 700, r: 1.7, colour: "#fff", halo: GLOW, flow: "G", takes: 18, waits: 9.5 },
      { x: 1180, y: 430, r: 1.3, colour: far, flow: "D", takes: 21, waits: 16 },
      { x: 1340, y: 700, r: 1.8, colour: near, halo: GLOW, flow: "H", takes: 16, waits: 6.5 },
      { x: 540, y: 380, r: 1.3, colour: "#fff", flow: "F", takes: 24, waits: 18 },
      { x: 300, y: 540, r: 1.5, colour: far, halo: GLOW, flow: "A", takes: 19, waits: 10 },
      { x: 1080, y: 320, r: 1.4, colour: near, flow: "E", takes: 20, waits: 4.5 }
    ],
    flares: [
      { x: 236, y: 290, r: 56, strength: flares[0], arm: [16.8, 2.16], flow: "D", takes: 23, waits: 0 },
      { x: 1330, y: 214, r: 70, strength: flares[1], arm: [21, 2.7], flow: "G", takes: 27, waits: 6 },
      { x: 900, y: 360, r: 30, strength: flares[2], flow: "B", takes: 25, waits: 12 }
    ],
    flareLight,
    cross: "#fff"
  };
}

const SP_GLOW: Halo = { blurs: [4], reach: 0.75 };
const MP_GLOW: Halo = { blurs: [4.5], reach: 0.75 };
const SP_HOT: Halo = { blurs: [10, 10.4], reach: 1 };
const MP_HOT: Halo = { blurs: [12, 12.4], reach: 1 };

export const MOTION: Readonly<Record<BackgroundScreen, BackgroundMotion>> = {
  lobby: lobbyMotion({
    near: "#5effd8",
    warm: "#ffd27a",
    far: "#bffff2",
    dashes: ["#bffff2", "#ffe9b8"],
    flares: [0.4, 0.34, 0.28],
    flareLight: [{ at: 16, colour: "#bffff2", strength: 0.9 }, { at: 52, colour: "#4affd2", strength: 0.2 }]
  }),
  "mp-lobby": lobbyMotion({
    near: "#b47cff",
    warm: "#69b6ff",
    far: "#d9c2ff",
    dashes: ["#e9deff", "#cfe6ff"],
    flares: [0.38, 0.32, 0.26],
    flareLight: [{ at: 18, colour: "#d9c2ff", strength: 0.9 }, { at: 58, colour: "#8e55ff", strength: 0.24 }]
  }),
  "sp-room": {
    pieces: [
      { picture: "/assets/backgrounds/sp-room-glow.svg?v=1", box: [-40, -32, 1680, 972], drift: { by: [12, -10], degrees: 0.4, around: [800, 520], takes: 42 } },
      { picture: "/assets/backgrounds/sp-room-front.svg?v=1", box: [0, 0, 1600, 900] },
      { picture: "/assets/backgrounds/sp-room-tile-1.svg?v=1", box: [487, 210, 140, 146], drift: { by: [-7.061, 4.94], degrees: -0.5, around: [573.27, 541.485], takes: 48 } },
      { picture: "/assets/backgrounds/sp-room-tile-2.svg?v=1", box: [1023, 635, 127, 133], drift: { by: [3.67, -4.665], degrees: 0.4, around: [1541.376, 672.782], takes: 52 } }
    ],
    stars: [],
    ways: [],
    glints: [
      { x: 210, y: 230, r: 1.8, colour: "#ffd27a", halo: SP_GLOW, flow: "A", takes: 16, waits: 0 },
      { x: 520, y: 600, r: 2.6, colour: "#fff", halo: SP_HOT, flow: "E", takes: 13, waits: 5 },
      { x: 850, y: 320, r: 1.6, colour: "#55ffd6", halo: SP_GLOW, flow: "C", takes: 20, waits: 8 },
      { x: 1190, y: 500, r: 2.2, colour: "#ffd27a", halo: SP_GLOW, flow: "G", takes: 17, waits: 3 },
      { x: 1450, y: 260, r: 1.8, colour: "#fff", flow: "H", takes: 15, waits: 11 }
    ],
    glintStrength: 0.55,
    flares: [
      { x: 1318, y: 318, r: 56, strength: 0.34, arm: [14, 0.9], heart: 2, flow: "D", takes: 24, waits: 0 },
      { x: 382, y: 596, r: 44, strength: 0.24, arm: [14, 0.9], heart: 2, flow: "B", takes: 27, waits: 7 }
    ],
    flareLight: [{ at: 18, colour: "#ffd27a", strength: 0.88 }, { at: 58, colour: "#7a4b12", strength: 0.22 }],
    cross: "#fff4ce",
    bright: 0.84
  },
  "mp-room": {
    pieces: [
      { picture: "/assets/backgrounds/mp-room-glow-1.svg?v=1", box: [-40, 45, 1190, 895], drift: { by: [-18, -12], degrees: 0.7, around: [300, 680], takes: 40 } },
      { picture: "/assets/backgrounds/mp-room-glow-2.svg?v=1", box: [435, -40, 1205, 920], drift: { by: [16, 18], degrees: -0.8, around: [1320, 220], takes: 46 } },
      { picture: "/assets/backgrounds/mp-room-front.svg?v=1", box: [0, 0, 1600, 900] },
      { picture: "/assets/backgrounds/mp-room-tile-1.svg?v=1", box: [495, 157, 157, 153], drift: { by: [4.525, 7.955], degrees: -0.8, around: [781.804, 440.468], takes: 44 } },
      { picture: "/assets/backgrounds/mp-room-tile-2.svg?v=1", box: [918, 625, 154, 151], drift: { by: [-7.42, -2.367], degrees: 0.7, around: [1261.497, 781.341], takes: 49 } }
    ],
    stars: [],
    ways: [],
    glints: [
      { x: 250, y: 240, r: 2.2, colour: "#ff5fd6", halo: MP_GLOW, flow: "A", takes: 15, waits: 0 },
      { x: 520, y: 600, r: 1.6, colour: "#fff", flow: "C", takes: 19, waits: 3 },
      { x: 820, y: 330, r: 3, colour: "#ffc7f2", halo: MP_HOT, flow: "E", takes: 13, waits: 6 },
      { x: 1080, y: 500, r: 2.2, colour: "#ffb65f", halo: MP_GLOW, flow: "G", takes: 16, waits: 9 },
      { x: 1320, y: 250, r: 2.6, colour: "#fff", halo: MP_HOT, flow: "H", takes: 14, waits: 4 }
    ],
    glintStrength: 0.62,
    flares: [
      { x: 190, y: 270, r: 60, strength: 0.34, arm: [16, 0.9], heart: 2.1, flow: "D", takes: 23, waits: 0 },
      { x: 1370, y: 608, r: 50, strength: 0.24, arm: [16, 0.9], heart: 2.1, flow: "B", takes: 26, waits: 7 }
    ],
    flareLight: [{ at: 18, colour: "#ffc7f2", strength: 0.88 }, { at: 58, colour: "#ff5fd6", strength: 0.22 }],
    cross: "#ffc7f2",
    bright: 0.88
  }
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

/** The stars of the theme Twilight on a screen, in three pictures (`components/background/Twilight.tsx`). */
export const starPictures = (screen: BackgroundScreen): readonly string[] => [1, 2, 3].map((nth) => `/assets/backgrounds/themes/twilight/${screen}-stars-${nth}.svg?v=1`);
