import type { CSSProperties } from "react";

import { Light, ThemePlane, type OnScreen } from "./parts";

/** Drops that fall from over the picture, and where one lands a ring grows and fades. The larger the ring, the nearer it is: so the lower it lies. */
export function Rain({ screen }: OnScreen) {
  const palette = PALETTES[screen];
  return (
    <ThemePlane colours={Object.fromEntries(palette.map((colour, nth) => [`--colour-${nth}`, colour]))}>
      <style>{MOTIONS}</style>
      {(screen === "lobby" ? LOBBY : OTHERS).flatMap(([x, ring, long, lean], nth) => {
        const colour = `var(--colour-${nth % palette.length})`;
        const [y, begins] = [554 + 3.164 * ring, beginsAt(nth)];
        const falls = y + 79;
        return [
          <Light key={`drop ${nth}`} x={round(x - lean * falls)} y={long / 2 - 79} half={long / 2 + 1} motion={{ "--aside": round(lean * falls), "--falls": round(falls), animation: `dropFalls ${begins}` } as CSSProperties}>
            <path d={`M${(-lean * long) / 2} ${-long / 2}l${lean * long} ${long}`} stroke={colour} />
          </Light>,
          ...RING.map(({ name, size, line }) => (
            <Light key={`${name} ${nth}`} x={x} y={round(y)} half={round(size * ring + line / 2 + 1, 2)} motion={{ animation: `${name} ${begins}` }}>
              <ellipse rx={round(size * ring, 2)} ry={round(0.3 * size * ring, 2)} fill="none" stroke={colour} strokeWidth={line} />
            </Light>
          ))
        ];
      })}
    </ThemePlane>
  );
}

const round = (value: number, places = 1): number => Number(value.toFixed(places));

/**
 * A ring's line should stay one unit thick, but it grows with the ring. So a ring is two pictures, one with a bold line and
 * one with a fine one. The first grows only to a part of the whole `size`, and gives way to the second there.
 */
const RING = [
  { name: "ringBegins", size: 0.36, line: 2.2 },
  { name: "ringGrows", size: 1, line: 1.6 }
] as const;

/** From one drop to the next at the same place, in seconds. */
const ROUND = 1.67;
/** So many are written into one animation: at each end of an animation's round the page's own thread looks at all of them again. */
const ROUNDS = 48;
/** Each a little after the one before, and not all in the same round: so not all animations end together. */
const beginsAt = (nth: number): string => `${ROUNDS * ROUND}s linear ${-round((nth / 79 + (nth % ROUNDS)) * ROUND, 3)}s infinite`;

/** One round of the rain, written out as often as there are rounds. */
const motion = (name: string, steps: readonly (readonly [at: number, says: string])[]): string =>
  `@keyframes ${name}{${Array.from({ length: ROUNDS }, (_, nth) => steps.map(([at, says]) => `${round((100 * (nth + at)) / ROUNDS, 3)}%{${says}}`).join("")).join("")}100%{${steps[0]![1]}}}`;

const to = (part: number): string => `translate(calc(${part} * var(--aside) * var(--unit)),calc(${part} * var(--falls) * var(--unit)))`;
const MOTIONS = [
  motion("dropFalls", [[0, `transform:${to(0)} scale(1);opacity:0`], [0.25, "opacity:1"], [0.285, `transform:${to(0.95)} scale(1)`], [0.3, `transform:${to(1)} scale(0);opacity:1`], [0.31, "opacity:0"]]),
  motion("ringBegins", [[0, "transform:scale(1);opacity:0"], [0.01, "transform:scale(0);opacity:0"], [0.02, "opacity:1"], [0.3, "transform:scale(0)"], [0.384, "opacity:1"], [0.552, "transform:scale(1);opacity:0"]]),
  motion("ringGrows", [[0, "transform:scale(1);opacity:0"], [0.01, "transform:scale(0)"], [0.3, "transform:scale(0);opacity:0"], [0.384, "opacity:.1"], [0.552, "opacity:.95"], [0.72, "opacity:.42"]])
].join("");

/** The drops have them in turn. */
const PALETTES: Readonly<Record<OnScreen["screen"], readonly string[]>> = {
  lobby: ["#fff", "#ff9", "#ff0"],
  "mp-lobby": ["#000", "#be0027", "#cf8d2e", "#e4e932", "#2c9f45", "#371777", "#52325d", "#511378"],
  "sp-room": ["#037ef3", "#f85a40", "#30c39e", "#0a8ea0", "#f48924", "#ffc845", "#52565e", "#caccd1", "#f3f4f7"],
  "mp-room": ["#004d73", "#00334e", "#007fdb", "#dbebfa", "#832561", "#11862f", "#bfca02", "#848a8c"]
};

/** Where it lands from the left, how far its ring grows, how long the drop is, and how far it goes aside for each unit it falls. */
type Drop = readonly [x: number, ring: number, long: number, lean: number];

const LOBBY: readonly Drop[] = [
  [672, 26.1, 5, 0.23], [61, 8.4, 12, 0.1], [1205, 40.8, 13, 0.12], [1445, 32.9, 17, 0.33], [313, 37.3, 11, 0.35], [1235, 19.9, 7, 0.3], [1156, 2.9, 14, 0.24], [1141, 3.8, 21, 0.16],
  [375, 1.6, 15, 0.3], [489, 24.5, 10, 0.16], [1072, 6.5, 13, 0.18], [449, 38.7, 6, 0.32], [895, 18.6, 10, 0.14], [894, 7.1, 9, 0.13], [627, 7.7, 10, 0.28], [1249, 22.3, 9, 0.12],
  [93, 48.9, 6, 0.31], [1237, 10.4, 15, 0.29], [344, 32.7, 20, 0.18], [866, 29.9, 16, 0.18], [1104, 26.5, 19, 0.22], [1501, 41.4, 21, 0.3], [765, 10.1, 12, 0.18], [1150, 21.5, 20, 0.16],
  [193, 8, 8, 0.35], [1358, 48.7, 21, 0.21], [1259, 34.8, 8, 0.33], [510, 47.2, 11, 0.27], [1292, 18.4, 20, 0.32], [503, 41.7, 16, 0.11], [560, 1.8, 8, 0.27], [1082, 46.6, 18, 0.16],
  [132, 48.2, 13, 0.23], [450, 11.6, 21, 0.33], [430, 2.1, 16, 0.31], [378, 24.3, 11, 0.35], [549, 9.5, 11, 0.28], [1095, 2.4, 6, 0.33], [1148, 36.7, 19, 0.13], [1469, 21.7, 11, 0.32],
  [1426, 49.4, 7, 0.28], [116, 34.5, 11, 0.15], [494, 5.5, 7, 0.14], [107, 47.6, 14, 0.23], [675, 3.5, 12, 0.17], [607, 35.9, 22, 0.15], [301, 7.4, 21, 0.27], [369, 10.3, 11, 0.2],
  [28, 19.2, 15, 0.32], [470, 2, 18, 0.12], [1495, 20.9, 19, 0.15], [312, 46.5, 18, 0.34], [484, 17.5, 5, 0.34], [1212, 37.2, 13, 0.34], [1020, 45, 8, 0.16], [1045, 18.8, 15, 0.32],
  [1089, 47.9, 8, 0.14], [139, 35.2, 16, 0.29], [1320, 5.5, 12, 0.12], [1174, 12.1, 14, 0.32], [1010, 10.3, 18, 0.19], [1448, 5.7, 20, 0.28], [147, 30.3, 20, 0.32], [337, 48, 6, 0.18],
  [306, 27.3, 10, 0.36], [666, 45, 13, 0.29], [1246, 32, 8, 0.23], [583, 20.2, 10, 0.22], [1242, 2.9, 20, 0.11], [1157, 47.3, 12, 0.13], [1518, 42.8, 12, 0.27], [75, 8.9, 13, 0.12],
  [844, 9.4, 19, 0.27], [424, 20.4, 17, 0.3], [695, 15, 13, 0.14], [333, 42, 8, 0.34], [472, 7.2, 11, 0.34], [302, 41.9, 5, 0.22], [1278, 45.5, 18, 0.23], [248, 18.5, 14, 0.16]
];

const OTHERS: readonly Drop[] = [
  [758, 49.8, 12, 0.22], [0, 29.3, 12, 0.32], [99, 27.6, 6, 0.15], [1347, 11.9, 18, 0.19], [1466, 29.8, 21, 0.17], [1178, 42.4, 8, 0.26], [804, 22, 18, 0.35], [310, 3.8, 17, 0.34],
  [1153, 19.3, 17, 0.36], [336, 35.5, 9, 0.23], [460, 26.7, 10, 0.33], [1293, 45.1, 17, 0.16], [265, 35.4, 10, 0.26], [188, 38.5, 15, 0.33], [1047, 33.9, 15, 0.32], [131, 39.2, 12, 0.24],
  [1219, 45.5, 19, 0.11], [1092, 18.5, 6, 0.31], [435, 5.6, 19, 0.19], [453, 16.6, 9, 0.2], [701, 8.1, 15, 0.22], [1126, 0.8, 17, 0.14], [453, 28.3, 21, 0.31], [354, 5.7, 13, 0.25],
  [1460, 38.9, 17, 0.32], [648, 3.4, 7, 0.11], [1349, 39.4, 20, 0.18], [983, 32.7, 19, 0.12], [1260, 3, 10, 0.26], [14, 19.6, 20, 0.14], [1026, 41, 10, 0.36], [339, 12.4, 12, 0.12],
  [753, 25.5, 17, 0.11], [1331, 0.4, 6, 0.3], [1236, 15.2, 10, 0.35], [1461, 32, 10, 0.23], [1083, 33.1, 9, 0.31], [1357, 46.3, 11, 0.35], [183, 10.9, 18, 0.17], [1275, 32.4, 18, 0.25],
  [1086, 43.5, 22, 0.1], [277, 33.4, 21, 0.18], [238, 42.7, 6, 0.33], [763, 23.3, 11, 0.11], [425, 29.9, 6, 0.35], [250, 0.7, 13, 0.17], [992, 1.5, 11, 0.32], [594, 33, 8, 0.31],
  [1264, 19.2, 9, 0.26], [125, 12.8, 5, 0.35], [257, 9.2, 10, 0.25], [1400, 10.6, 22, 0.12], [1426, 47.7, 8, 0.27], [1381, 25.7, 11, 0.17], [339, 40.3, 19, 0.13], [1277, 20, 16, 0.26],
  [217, 42, 17, 0.11], [1114, 15.3, 17, 0.18], [90, 29, 6, 0.33], [1287, 21.1, 19, 0.3], [544, 13.3, 18, 0.31], [1032, 4.8, 16, 0.33], [1277, 3.8, 21, 0.2], [473, 46.2, 7, 0.11],
  [1525, 34.5, 9, 0.22], [1108, 26.3, 8, 0.13], [793, 39.8, 12, 0.19], [695, 34.9, 19, 0.26], [44, 6.8, 11, 0.35], [142, 29.3, 19, 0.11], [987, 28, 18, 0.14], [94, 25.6, 21, 0.32],
  [966, 9.3, 6, 0.31], [1147, 12.9, 14, 0.25], [257, 26.1, 10, 0.28], [1399, 40.3, 13, 0.14], [1372, 30.3, 8, 0.33], [716, 48.4, 11, 0.14], [751, 10.7, 8, 0.12], [332, 23.3, 19, 0.26]
];
