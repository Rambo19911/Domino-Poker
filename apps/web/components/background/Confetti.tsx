import { Light, ThemePlane, type OnScreen } from "./parts";

/** Four-pointed pieces that fall and turn over as they go, half of them a screen above the others: so they never run out. */
export function Confetti({ screen }: OnScreen) {
  const { palette, order } = COLOURS[screen];
  const { from, pieces } = screen === "lobby" ? LOBBY : OTHERS;
  return (
    <ThemePlane colours={Object.fromEntries(palette.map((colour, nth) => [`--colour-${nth}`, colour]))}>
      {[from, from - FALLS].map((y) =>
        pieces.map(([x, size, takes, begins], nth) => (
          <Light key={`${x} ${y}`} x={x} y={y} half={REACH * size + 1} motion={{ animation: `tumbles ${takes}s linear ${begins}s infinite` }}>
            <path d={PIECE} fill={`var(--colour-${order[nth]})`} transform={`scale(${size}) translate(-50 -50)`} />
          </Light>
        ))
      )}
    </ThemePlane>
  );
}

/** Its middle is at 50, 50, and no point of it is farther away than so much. */
const PIECE = "M59.5,60.5l-8,23.7c-0.5,1.4-2.5,1.4-2.9,0 l-8-23.7c-0.2-0.5-0.5-0.8-1-1l-23.7-8c-1.4-0.5-1.4-2.5,0-2.9l23.7-8c0.5-0.2,0.8-0.5,1-1l8-23.7c0.5-1.4,2.5-1.4,2.9,0l8,23.7 c0.2,0.5,0.5,0.8,1,1l23.7,8c1.4,0.5,1.4,2.5,0,2.9l-23.7,8C60,59.6,59.6,60,59.5,60.5z";
const REACH = 36;
/** How far a piece falls before it begins again (`tumbles` in `background-motion.css`). */
const FALLS = 803;

/** Each screen's colours, and which of them each piece has. */
const COLOURS = {
  lobby: { palette: ["#ddd", "#fff", "#aaa"], order: "0120210021021111122001102" },
  "mp-lobby": { palette: ["#00a78e", "#00bce4", "#d20962", "#7d3f98", "#7ac143", "#f47721"], order: "0121333024020012100445415" },
  "sp-room": { palette: ["#f48924", "#52565e", "#f85a40", "#caccd1", "#f3f4f7", "#ffc845", "#037ef3", "#0a8ea0"], order: "0123434520560016105002732" },
  "mp-room": { palette: ["#6a67ce", "#ffb900", "#3be8b0", "#fc636b", "#1aafd0"], order: "0123333120120012100002034" }
} as const;

interface Falling {
  /** From what height the lower half falls. */
  readonly from: number;
  /** How far from the left it is, its size, how long it takes, and when it begins. */
  readonly pieces: readonly (readonly [x: number, size: number, takes: number, begins: number])[];
}

const LOBBY: Falling = {
  from: 693.477,
  pieces: [
    [603.914, 0.364, 100, -50.319], [1199.603, 0.398, 50, -36.878], [1305.278, 0.341, 100, -16.593], [1009.992, 0.354, 50, -41.294], [585.46, 0.486, 100, -93.493],
    [310.335, 0.24, 50, -41.705], [1254.593, 0.414, 50, -46.702], [1030.165, 0.289, 50, -31.079], [1019.341, 0.488, 50, -5.801], [239.576, 0.475, 100, -45.894],
    [1237.629, 0.349, 100, -61.987], [988.971, 0.288, 100, -1.787], [22.704, 0.274, 100, -54.038], [1142.285, 0.236, 100, -51.856], [891.117, 0.29, 50, -36.13],
    [294.467, 0.345, 50, -4.358], [798.488, 0.354, 50, -36.428], [267.55, 0.238, 100, -51.654], [408.324, 0.345, 100, -58.535], [1438.604, 0.485, 50, -23.662],
    [6.4, 0.216, 50, -24.389], [635.92, 0.228, 50, -9.154], [1205.226, 0.468, 100, -40.421], [1471.197, 0.386, 100, -81.17], [1447.454, 0.478, 100, -21.98]
  ]
};

const OTHERS: Falling = {
  from: 651.547,
  pieces: [
    [1374.215, 0.442, 100, -97.788], [635.209, 0.457, 100, -17.206], [98.27, 0.479, 50, -40.226], [1375.668, 0.218, 50, -21.344], [731.637, 0.24, 100, -77.765],
    [1452.714, 0.41, 50, -24.43], [329.917, 0.294, 100, -44.288], [524.09, 0.267, 50, -9.488], [668.092, 0.279, 100, -30.875], [1506.514, 0.428, 100, -56.753],
    [498.463, 0.398, 50, -33.57], [777.7, 0.256, 50, -43.904], [1112.968, 0.279, 50, -32.35], [322.817, 0.436, 50, -37.19], [143.381, 0.288, 50, -24.221],
    [370.272, 0.235, 50, -17.356], [444.618, 0.294, 50, -20.351], [182.459, 0.471, 50, -49.642], [1141.884, 0.309, 50, -41.779], [1489.182, 0.336, 100, -32.126],
    [700.049, 0.339, 50, -23.925], [679.504, 0.215, 50, -22.429], [104.962, 0.312, 100, -93.917], [390.998, 0.258, 100, -76.29], [859.303, 0.434, 100, -92.433]
  ]
};
