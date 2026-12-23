import { FULL, glow, ring, type Mark, type Pen } from "../../slam/particles";
import { launchRockets } from "./fireworks";
import { drawLeaf, drawWreath, LEAF_KINDS, loadLaurel } from "./laurelArt";
import { SHOWN_MS, type VictoryFx, type VictoryStage } from "./victoryFx";

/** The wreath's side: the avatar is 44 % of it. */
const SIDE = 400;
/** Where in its height the avatar's middle is. */
const MIDDLE = 0.455;
/** The emerald, below the avatar's middle. */
const EMERALD = SIDE * (0.828 - MIDDLE);
/** The leaves lay themselves on this circle, in two rows on each side. */
const CIRCLE = 152;
const ROW = 14;
const LEAVES = 15;
const LEAF_GAP_MS = 62;
const LEAF_FLIGHT_S = 0.85;
/** The leaves become the wreath, at one blow. */
const WREATH_MS = 1_450;
const RAYS = 14;
const RAY = { long: 560, wide: 46 };
const GOLD = "#ffd873";

const PACE = 1.25;

/** For who comes 2nd to 4th in a cup's final. */
export const finalistLaurel: VictoryFx = { id: "laurel.finalist", ms: SHOWN_MS, pace: PACE, stillAt: 2_000, load: loadLaurel, begin: crown };

/** For a cup's champion: the wreath, and then twelve rockets round it. */
export const championLaurel: VictoryFx = {
  id: "laurel.champion",
  ms: SHOWN_MS,
  pace: PACE,
  stillAt: 3_150,
  load: loadLaurel,
  begin(stage) {
    crown(stage);
    launchRockets(stage, { count: 12, gapMs: 250, afterMs: 1_500 });
  }
};

/** Golden leaves fly in from both sides, lay themselves round the winner, and are a wreath with an emerald in it. */
function crown(stage: VictoryStage): void {
  const { make: { between, angle, oneOf, spark, ember }, endsAt, later, mark, flash, shake, scatter } = stage;
  // It is there until the winner is taken off the screen, and goes with it.
  const untilEnd = endsAt / 1_000 + 1;
  mark(rays(untilEnd));
  for (const side of [-1, 1]) {
    for (let nth = 0; nth < LEAVES; nth++) {
      for (const row of [-1, 1]) {
        const delay = nth * LEAF_GAP_MS + (row > 0 ? 40 : 0);
        later(delay, () => mark(leaf(stage, side, nth, row, (WREATH_MS + 170 - delay) / 1_000)));
      }
    }
  }
  later(WREATH_MS, () => {
    mark(wreath(untilEnd));
    flash({ color: "#fff0b8", brightness: 0.42 });
    shake(0.7);
    mark(ring(GOLD, { speed: 1_200, width: 26, life: 0.7 }));
    scatter(170, () => spark({ x: 0, y: 0 }, angle(), between(250, 900), oneOf(["#ffe9a8", "#ffc94d"]), { gravity: 260, drag: 0.97, life: between(0.8, 1.7) }));
  });
  for (let ms = WREATH_MS + 50; ms < endsAt - 600; ms += 100) {
    later(ms, () => scatter(5, () => ember({ x: between(-260, 260), y: between(-120, 240) }, GOLD, { size: between(2, 6) })));
  }
}

/** Fast at first, and slower as it comes near. */
const slowing = (part: number): number => 1 - (1 - part) ** 3;

function leaf({ make: { between }, edges }: VictoryStage, side: number, nth: number, row: number, life: number): Mark {
  const at = Math.PI / 2 + side * (0.2 + (nth / LEAVES) * 2.35);
  const to = { x: Math.cos(at) * (CIRCLE + row * ROW), y: Math.sin(at) * (CIRCLE + row * ROW) - 6 };
  const from = { x: side * edges.right * between(0.8, 1.15), y: between(edges.top, edges.bottom) };
  const turned = at + side * (Math.PI / 2) - row * side * 0.55;
  const spin = between(-7, 7);
  const long = (29 - nth * 0.5) * 2.14;
  const kind = (nth * 2 + (row > 0 ? 1 : 0)) % LEAF_KINDS;
  return {
    age: 0,
    life,
    solid: true,
    draw: (pen, _part, age) => {
      const come = slowing(Math.min(1, age / LEAF_FLIGHT_S));
      const left = 1 - come;
      pen.save();
      // In an arc, and turning about its length as a leaf in the air does.
      pen.translate(from.x + (to.x - from.x) * come, from.y + (to.y - from.y) * come - Math.sin(come * Math.PI) * 120);
      pen.rotate(turned + left * spin);
      pen.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(left * spin * 1.3)));
      pen.globalAlpha = Math.min(1, age * 5) * Math.min(1, (life - age) * 7);
      drawLeaf(pen, kind, long);
      pen.restore();
    }
  };
}

const wreath = (life: number): Mark => ({
  age: 0,
  life,
  solid: true,
  draw: (pen, _part, age) => {
    const side = SIDE * (1.32 - 0.32 * slowing(Math.min(1, age / 0.2))) * (1 + 0.012 * Math.sin(age * 2));
    pen.save();
    pen.globalAlpha = Math.min(1, age * 9);
    drawWreath(pen, -side / 2, -side * MIDDLE, side, (age * 0.42) % 1.5);
    const lit = 0.55 + 0.45 * Math.sin(age * 3.4);
    glow(pen, 0, EMERALD, 32 + 13 * lit, "#3dffb4", 0.55 * lit);
    pen.restore();
  }
});

/** Beams of golden light that turn slowly behind the winner. */
const rays = (life: number): Mark => ({
  age: 0,
  life,
  draw: (pen: Pen, _part, age) => {
    pen.save();
    pen.rotate(age * 0.16);
    const light = pen.createLinearGradient(0, 0, 0, -RAY.long);
    light.addColorStop(0, `${GOLD}66`);
    light.addColorStop(1, `${GOLD}00`);
    pen.fillStyle = light;
    for (let nth = 0; nth < RAYS; nth++) {
      pen.rotate(FULL / RAYS);
      pen.globalAlpha = Math.min(1, age * 2) * (0.45 + 0.25 * Math.sin(age * 2 + nth * 2));
      pen.beginPath();
      pen.moveTo(0, 0);
      pen.lineTo(-RAY.wide, -RAY.long);
      pen.lineTo(RAY.wide, -RAY.long);
      pen.fill();
    }
    pen.restore();
  }
});
