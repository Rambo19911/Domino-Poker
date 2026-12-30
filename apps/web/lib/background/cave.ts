import type { BackgroundScreen } from "./motion";

/**
 * What moves in Crystal Cave. A screen of it is a place in three layers: far away the still picture that is the screen's
 * background (`--bg-*` in `styles/seasons/crystal-cave.css`), before it the walls, and near the eye crystals in the two lower
 * corners. The nearer a layer is, the farther it sways as the eye moves. All numbers are units of the far picture, 1920 wide and 1080
 * high, and 1080 wide and 1920 high in a window that is higher than wide; and seconds.
 */
export interface Cave {
  /** The background itself, for the light that goes about in it. */
  readonly far: Stone;
  readonly water?: readonly Water[];
  readonly drop?: Drop;
  readonly walls?: readonly Layer[];
  readonly boat?: Boat;
  readonly near?: readonly Layer[];
  /** They come out from behind one wall and go in behind the other. */
  readonly floats?: readonly Float[];
  /** Over a table that is seen from above there is nothing to go behind. */
  readonly floatsOver?: true;
  readonly motes?: readonly Mote[];
}

export interface Timed {
  readonly takes: number;
  /** Before nought: it is on its way already. */
  readonly waits?: number;
}

export type Point = readonly [x: number, y: number];
export type Box = readonly [x: number, y: number, wide: number, high: number];

/** A picture, and the light in it. Places in it are told from its own left upper corner. */
export interface Stone {
  /** The name of its file. */
  readonly picture: string;
  readonly lights?: readonly Light[];
  readonly cores?: readonly Core[];
  readonly glints?: readonly Glint[];
}

export interface Layer extends Stone {
  readonly box: Box;
  /** So far to each side. */
  readonly sways: number;
  /** It is told from the right side of the window. */
  readonly corner?: "right";
}

/** Light that wanders through a stone: the picture that is there already, brighter, seen through a soft hole of the radius `reach`. */
export interface Light extends Timed {
  /** The middle of the hole at four moments. */
  readonly way: readonly [Point, Point, Point, Point];
  readonly reach: number;
  readonly bright: number;
}

/** The same without a way: it comes and goes where it is. */
export interface Core extends Timed {
  readonly at: Point;
  readonly reach: number;
  readonly bright: number;
  /** How much of it is left when it is weakest. */
  readonly from?: number;
}

/** A strip of the far picture slides to and fro over itself: what is mirrored in the water trembles. */
export interface Water extends Timed {
  readonly at: Box;
  readonly by: number;
  readonly strength: number;
}

/** It rocks on the water. */
export interface Boat extends Timed {
  readonly picture: string;
  readonly box: Box;
}

/** A large crystal that floats across the whole screen and turns. Its picture holds it twice, side by side, in two lights. */
export interface Float extends Timed {
  readonly picture: string;
  readonly wide: number;
  readonly y: number;
  /** How much lower it is in the middle of its way. */
  readonly rises: number;
  /** How long it takes to turn there and back. */
  readonly turns: number;
  /** From the right to the left. */
  readonly back?: true;
  readonly dim?: number;
}

/** A speck of dust that rises in the light. */
export interface Mote extends Timed {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly colour: string;
  readonly up: number;
}

/** A facet that catches the light for a moment. */
export interface Glint extends Timed {
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly colour?: string;
}

/** A drop falls from the height `from` into the lake, and two rings run away from it. */
export interface Drop extends Pick<Timed, "takes"> {
  readonly x: number;
  readonly y: number;
  readonly from: number;
  readonly r: number;
}

/** Each screen in a wide window, and in one that is higher than wide. In an upright window the place is one picture, and only its light, its water and a little dust move. */
export const CAVE: Readonly<Record<BackgroundScreen, Readonly<Record<"wide" | "upright", Cave>>>> = {
  lobby: {
    wide: {
      far: {
        picture: "lobby",
        cores: [{ at: [745, 330], reach: 330, takes: 13, bright: 1.6 }]
      },
      water: [{ at: [400, 790, 1120, 150], by: 6, takes: 5, strength: 0.8 }],
      drop: { x: 905, y: 962, from: 120, takes: 9, r: 95 },
      walls: [
        {
          picture: "lobby-left",
          box: [-238, 0, 810, 1080],
          sways: 5,
          lights: [{ way: [[330, 100], [300, 400], [330, 640], [420, 380]], reach: 200, takes: 19, bright: 2.3 }],
          cores: [{ at: [330, 760], reach: 230, takes: 8, bright: 1.8 }],
          glints: [
            { x: 352, y: 268, r: 22, takes: 11, waits: -2 },
            { x: 268, y: 560, r: 18, takes: 13, waits: -7 }
          ]
        },
        {
          picture: "lobby-right",
          box: [1204, 0, 810, 1080],
          sways: 5,
          lights: [{ way: [[560, 420], [520, 180], [440, 60], [590, 300]], reach: 190, takes: 23, waits: -6, bright: 2.3 }],
          glints: [
            { x: 575, y: 414, r: 24, takes: 10, waits: -6, colour: "#cfe2ff" },
            { x: 430, y: 150, r: 18, takes: 14, waits: -11, colour: "#cfe2ff" }
          ]
        }
      ],
      near: [
        {
          picture: "lobby-near-left",
          box: [-82, 226, 560, 607],
          sways: 15,
          cores: [{ at: [300, 420], reach: 210, takes: 7, waits: -3, bright: 1.75 }],
          glints: [
            { x: 478, y: 66, r: 30, takes: 9, waits: -4 },
            { x: 208, y: 190, r: 20, takes: 12, waits: -10 }
          ]
        },
        {
          picture: "lobby-near-right",
          box: [84, 176, 560, 392],
          sways: 15,
          corner: "right",
          cores: [{ at: [420, 260], reach: 170, takes: 9, waits: -5, bright: 1.8 }],
          glints: [{ x: 470, y: 26, r: 24, takes: 11, waits: -8 }]
        }
      ],
      floats: [
        { picture: "drift-1", wide: 250, y: 60, rises: 70, takes: 96, waits: -30, turns: 34 },
        { picture: "drift-2", wide: 176, y: 904, rises: -4, takes: 124, waits: -22, turns: 42, back: true }
      ],
      motes: [
        { x: 700, y: 640, r: 5, colour: "#cfe0ff", up: 330, takes: 21, waits: -3 },
        { x: 770, y: 560, r: 4, colour: "#cfe0ff", up: 300, takes: 26, waits: -14 },
        { x: 660, y: 420, r: 4, colour: "#cfe0ff", up: 230, takes: 19, waits: -9 },
        { x: 830, y: 700, r: 5, colour: "#cfe0ff", up: 380, takes: 29, waits: -21 },
        { x: 470, y: 820, r: 6, colour: "#ffc48a", up: 420, takes: 24, waits: -5 },
        { x: 395, y: 640, r: 5, colour: "#ff9ad8", up: 380, takes: 28, waits: -17 },
        { x: 250, y: 560, r: 5, colour: "#ff9ad8", up: 340, takes: 22, waits: -11 },
        { x: 520, y: 990, r: 7, colour: "#d9a8ff", up: 330, takes: 31, waits: -25 },
        { x: 1450, y: 760, r: 6, colour: "#9cc4ff", up: 420, takes: 27, waits: -8 },
        { x: 1540, y: 980, r: 6, colour: "#9cc4ff", up: 460, takes: 25, waits: -19 },
        { x: 1400, y: 560, r: 5, colour: "#ffd98a", up: 360, takes: 30, waits: -13 },
        { x: 1110, y: 990, r: 5, colour: "#d9a8ff", up: 170, takes: 23, waits: -2 }
      ]
    },
    upright: {
      far: {
        picture: "lobby-phone",
        lights: [
          { way: [[190, 760], [150, 1080], [200, 1330], [130, 900]], reach: 150, takes: 19, bright: 1.9 },
          { way: [[920, 860], [900, 1180], [950, 1440], [900, 1010]], reach: 150, takes: 23, waits: -7, bright: 2 }
        ],
        cores: [
          { at: [450, 290], reach: 150, takes: 13, bright: 1.6 },
          { at: [260, 1600], reach: 130, takes: 7, waits: -3, bright: 1.6 }
        ]
      },
      water: [{ at: [330, 1300, 460, 190], by: 6, takes: 5, strength: 0.8 }],
      motes: [
        { x: 430, y: 900, r: 7, colour: "#cfe0ff", up: 520, takes: 24, waits: -5 },
        { x: 560, y: 640, r: 6, colour: "#cfe0ff", up: 380, takes: 28, waits: -17 },
        { x: 330, y: 1650, r: 8, colour: "#ffb0dc", up: 420, takes: 26, waits: -11 },
        { x: 760, y: 1680, r: 7, colour: "#d9a8ff", up: 460, takes: 30, waits: -22 }
      ]
    }
  },
  "mp-lobby": {
    wide: {
      far: {
        picture: "mp-lobby",
        cores: [{ at: [920, 660], reach: 110, takes: 4.1, bright: 1.8, from: 0.3 }]
      },
      water: [
        { at: [420, 650, 1100, 190], by: 6, takes: 5, strength: 0.8 },
        { at: [520, 830, 900, 220], by: 8, takes: 6.5, strength: 0.7 }
      ],
      drop: { x: 1180, y: 930, from: 60, takes: 11, r: 90 },
      walls: [
        {
          picture: "mp-lobby-left",
          box: [-186, -10, 662, 1176],
          sways: 5,
          lights: [{ way: [[180, 560], [260, 620], [330, 470], [210, 440]], reach: 170, takes: 17, bright: 1.9 }],
          cores: [{ at: [510, 772], reach: 200, takes: 3.4, bright: 1.7, from: 0.45 }],
          glints: [
            { x: 278, y: 436, r: 22, takes: 11, waits: -2 },
            { x: 372, y: 590, r: 18, takes: 13, waits: -8 }
          ]
        },
        {
          picture: "mp-lobby-right",
          box: [1418, 0, 608, 1080],
          sways: 5,
          lights: [{ way: [[430, 640], [500, 420], [470, 200], [360, 500]], reach: 170, takes: 21, waits: -8, bright: 1.9 }],
          cores: [{ at: [192, 860], reach: 190, takes: 2.9, waits: -1, bright: 1.7, from: 0.45 }],
          glints: [{ x: 556, y: 385, r: 18, takes: 12, waits: -5, colour: "#b8ffe0" }]
        }
      ],
      boat: { picture: "mp-lobby-boat", box: [452, 838, 400, 259.29], takes: 7 },
      near: [
        {
          picture: "mp-lobby-near-right",
          box: [110, 150, 520, 405],
          sways: 15,
          corner: "right",
          cores: [{ at: [345, 260], reach: 170, takes: 8, waits: -5, bright: 1.7 }],
          glints: [{ x: 404, y: 18, r: 24, takes: 10, waits: -7, colour: "#b8ffe0" }]
        }
      ],
      floats: [
        { picture: "drift-1", wide: 230, y: 846, rises: -44, takes: 104, waits: -60, turns: 34 },
        { picture: "drift-2", wide: 160, y: 796, rises: 30, takes: 128, waits: -110, turns: 42, back: true }
      ],
      motes: [
        { x: 268, y: 850, r: 6, colour: "#ffc48a", up: 420, takes: 23, waits: -3 },
        { x: 250, y: 640, r: 5, colour: "#ffb0dc", up: 380, takes: 27, waits: -14 },
        { x: 110, y: 760, r: 6, colour: "#d9a8ff", up: 460, takes: 25, waits: -9 },
        { x: 420, y: 960, r: 5, colour: "#ffc48a", up: 340, takes: 29, waits: -21 },
        { x: 960, y: 760, r: 4, colour: "#cfe0ff", up: 260, takes: 24, waits: -5 },
        { x: 1120, y: 960, r: 5, colour: "#cfe0ff", up: 330, takes: 28, waits: -17 },
        { x: 1660, y: 900, r: 6, colour: "#ffc48a", up: 440, takes: 22, waits: -11 },
        { x: 1740, y: 700, r: 5, colour: "#9af0c4", up: 420, takes: 31, waits: -25 },
        { x: 1820, y: 520, r: 6, colour: "#9cc4ff", up: 360, takes: 27, waits: -8 },
        { x: 1590, y: 960, r: 5, colour: "#ffd98a", up: 380, takes: 25, waits: -19 }
      ]
    },
    upright: {
      far: {
        picture: "mp-lobby-phone",
        cores: [
          { at: [285, 1462], reach: 190, takes: 3.4, bright: 1.6, from: 0.45 },
          { at: [433, 1652], reach: 130, takes: 2.9, waits: -1, bright: 1.6, from: 0.45 },
          { at: [1054, 1324], reach: 150, takes: 4.1, waits: -2, bright: 1.6, from: 0.4 },
          { at: [1000, 1800], reach: 200, takes: 8, waits: -5, bright: 1.6 },
          { at: [326, 250], reach: 110, takes: 9, bright: 1.8 },
          { at: [890, 262], reach: 110, takes: 11, waits: -6, bright: 1.8 }
        ]
      },
      water: [{ at: [380, 1180, 520, 330], by: 6, takes: 5, strength: 0.8 }],
      motes: [
        { x: 300, y: 1420, r: 7, colour: "#ffc48a", up: 420, takes: 24, waits: -5 },
        { x: 640, y: 1500, r: 6, colour: "#cfe0ff", up: 400, takes: 28, waits: -17 },
        { x: 950, y: 1640, r: 7, colour: "#9af0c4", up: 420, takes: 26, waits: -11 }
      ]
    }
  },
  "sp-room": {
    wide: {
      far: {
        picture: "sp-room",
        lights: [{ way: [[620, 420], [980, 640], [1330, 460], [960, 300]], reach: 430, takes: 37, bright: 2.4 }]
      },
      walls: [
        {
          picture: "sp-room-ring",
          box: [-19, -11, 1958, 1102],
          sways: 4,
          lights: [
            { way: [[140, 300], [110, 640], [420, 930], [260, 640]], reach: 260, takes: 24, bright: 1.9 },
            { way: [[1500, 140], [1800, 420], [1820, 720], [1660, 380]], reach: 270, takes: 29, waits: -9, bright: 1.9 }
          ],
          glints: [
            { x: 128, y: 772, r: 20, takes: 12, waits: -2 },
            { x: 313, y: 992, r: 24, takes: 14, waits: -9 },
            { x: 1666, y: 978, r: 20, takes: 11, waits: -5 },
            { x: 1650, y: 92, r: 20, takes: 13, waits: -11 }
          ]
        }
      ],
      near: [
        {
          picture: "sp-room-near-left",
          box: [-150, 220, 460, 460],
          sways: 11,
          cores: [{ at: [150, 330], reach: 200, takes: 11, waits: -4, bright: 1.6 }]
        },
        {
          picture: "sp-room-near-right",
          box: [80, 100, 620, 620],
          sways: 11,
          corner: "right",
          cores: [{ at: [430, 400], reach: 260, takes: 9, bright: 1.6 }],
          glints: [{ x: 210, y: 180, r: 24, takes: 10, waits: -7 }]
        }
      ],
      floats: [
        { picture: "drift-1", wide: 240, y: 400, rises: 50, takes: 118, waits: -96, turns: 38, dim: 0.85 },
        { picture: "drift-2", wide: 190, y: 876, rises: 8, takes: 140, waits: -38, turns: 46, back: true, dim: 0.85 }
      ],
      floatsOver: true,
      motes: [
        { x: 1360, y: 820, r: 5, colour: "#d9a8ff", up: 260, takes: 26, waits: -4 },
        { x: 1500, y: 700, r: 6, colour: "#ffb0dc", up: 300, takes: 29, waits: -16 },
        { x: 1620, y: 640, r: 5, colour: "#9cc4ff", up: 240, takes: 24, waits: -9 },
        { x: 300, y: 760, r: 5, colour: "#ffd98a", up: 280, takes: 31, waits: -21 },
        { x: 960, y: 960, r: 4, colour: "#cfe0ff", up: 200, takes: 27, waits: -12 },
        { x: 1240, y: 420, r: 4, colour: "#d9a8ff", up: 220, takes: 25, waits: -6 }
      ]
    },
    upright: {
      far: {
        picture: "sp-room-phone",
        lights: [
          { way: [[540, 700], [700, 1080], [420, 1260], [380, 880]], reach: 400, takes: 33, bright: 2.2 },
          { way: [[30, 620], [40, 1000], [60, 1400], [30, 820]], reach: 200, takes: 22, waits: -4, bright: 1.9 },
          { way: [[960, 1740], [540, 1830], [110, 1720], [330, 1800]], reach: 230, takes: 25, waits: -9, bright: 1.8 }
        ],
        glints: [
          { x: 1010, y: 520, r: 24, takes: 11, waits: -2 },
          { x: 870, y: 1690, r: 26, takes: 13, waits: -7 }
        ]
      },
      motes: [
        { x: 420, y: 1300, r: 6, colour: "#d9a8ff", up: 420, takes: 27, waits: -8 },
        { x: 720, y: 1100, r: 6, colour: "#9cc4ff", up: 380, takes: 31, waits: -20 }
      ]
    }
  },
  "mp-room": {
    wide: {
      far: {
        picture: "mp-room",
        lights: [
          { way: [[640, 150], [690, 215], [640, 110], [600, 190]], reach: 165, takes: 17, bright: 2.1 },
          { way: [[1210, 120], [1290, 190], [1170, 235], [1240, 90]], reach: 165, takes: 21, waits: -8, bright: 2.1 }
        ],
        glints: [
          { x: 752, y: 262, r: 18, takes: 9, waits: -3 },
          { x: 1136, y: 304, r: 18, takes: 12, waits: -9, colour: "#cfe2ff" },
          { x: 1322, y: 168, r: 14, takes: 11, waits: -6, colour: "#cfe2ff" }
        ]
      },
      walls: [
        {
          picture: "mp-room-left",
          box: [-214, 0, 810, 1080],
          sways: 5,
          lights: [{ way: [[360, 520], [300, 760], [420, 330], [500, 160]], reach: 190, takes: 18, bright: 2 }],
          cores: [{ at: [236, 560], reach: 220, takes: 7, bright: 1.7 }],
          glints: [
            { x: 463, y: 84, r: 24, takes: 11, waits: -2 },
            { x: 540, y: 768, r: 20, takes: 13, waits: -8 }
          ]
        },
        {
          picture: "mp-room-right",
          box: [1150, -40, 810, 1080],
          sways: 5,
          lights: [{ way: [[420, 640], [300, 420], [700, 180], [740, 520]], reach: 200, takes: 23, waits: -7, bright: 2.1 }],
          glints: [{ x: 222, y: 314, r: 24, takes: 12, waits: -5, colour: "#cfe2ff" }]
        }
      ],
      near: [
        {
          picture: "mp-room-near-right",
          box: [70, 236, 720, 720],
          sways: 14,
          corner: "right",
          cores: [{ at: [350, 420], reach: 270, takes: 8, waits: -3, bright: 1.7 }],
          glints: [
            { x: 362, y: 82, r: 30, takes: 10, waits: -6 },
            { x: 200, y: 254, r: 20, takes: 14, waits: -10 }
          ]
        }
      ],
      floats: [
        { picture: "drift-1", wide: 240, y: 440, rises: -50, takes: 110, waits: -78, turns: 36, dim: 0.9 },
        { picture: "drift-2", wide: 190, y: 876, rises: 8, takes: 132, waits: -34, turns: 44, back: true, dim: 0.9 }
      ],
      motes: [
        { x: 1330, y: 900, r: 6, colour: "#ff9ad8", up: 420, takes: 24, waits: -4 },
        { x: 1560, y: 760, r: 7, colour: "#ffc48a", up: 380, takes: 28, waits: -15 },
        { x: 1440, y: 700, r: 5, colour: "#d9a8ff", up: 330, takes: 26, waits: -9 },
        { x: 1720, y: 640, r: 5, colour: "#9cc4ff", up: 320, takes: 30, waits: -22 },
        { x: 340, y: 760, r: 5, colour: "#ff9ad8", up: 380, takes: 25, waits: -12 },
        { x: 420, y: 500, r: 5, colour: "#d9a8ff", up: 300, takes: 29, waits: -19 },
        { x: 980, y: 980, r: 4, colour: "#cfe0ff", up: 260, takes: 27, waits: -7 }
      ]
    },
    upright: {
      far: {
        picture: "mp-room-phone",
        lights: [
          { way: [[320, 420], [400, 460], [240, 440], [350, 400]], reach: 130, takes: 18, bright: 2 },
          { way: [[800, 400], [900, 450], [740, 430], [860, 390]], reach: 130, takes: 22, waits: -8, bright: 1.9 }
        ],
        cores: [{ at: [540, 1890], reach: 260, takes: 7, waits: -2, bright: 1.6 }],
        glints: [{ x: 540, y: 1655, r: 30, takes: 11, waits: -4 }]
      },
      motes: [
        { x: 470, y: 1650, r: 7, colour: "#ff9ad8", up: 460, takes: 25, waits: -5 },
        { x: 640, y: 1560, r: 7, colour: "#ffc48a", up: 420, takes: 29, waits: -18 },
        { x: 860, y: 1700, r: 6, colour: "#9cc4ff", up: 400, takes: 27, waits: -11 }
      ]
    }
  }
};

/** The address of a picture of the Cave. The stylesheet asks for the far ones with the same, so each comes once. */
export const cavePicture = (name: string): string => `/assets/seasons/crystal-cave/${name}.avif?v=1`;

/** All pictures that lie on the background of a screen in a wide window. An upright one has none. */
export function cavePieces(screen: BackgroundScreen): readonly string[] {
  const { walls = [], boat, near = [], floats = [] } = CAVE[screen].wide;
  return [...walls, ...(boat === undefined ? [] : [boat]), ...near, ...floats].map(({ picture }) => cavePicture(picture));
}
