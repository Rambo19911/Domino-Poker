import { ring, type Particle } from "../particles";
import type { SlamFx, SlamStage } from "./slamFx";

/** The wings open in this many steps. */
const STEPS = 26;
const STEP_MS = 26;
/** Tiles this near glow. */
const GLOWS = 330;

/** Wings of fire open from under the tile. */
export const phoenix: SlamFx = {
  air: 40,
  light: { color: "#ff8a2b", brightness: 0.6 },
  before: ({ shade }) => shade(0.45),
  strike(stage) {
    const { between, angle, spark, ember } = stage.make;
    stage.shake(0.68);
    stage.blast(0.85, 1000, 1.4);
    stage.mark(ring("#ff7a1a", { speed: 950, width: 38, life: 0.6 }));
    for (let step = 0; step < STEPS; step++) stage.later(step * STEP_MS, () => openWings(stage, step / (STEPS - 1)));
    stage.scatter(90, () => spark({ x: 0, y: 0 }, angle(), between(200, 850), "#ffb347", { gravity: 600 }));
    stage.later(620, () => {
      stage.shade(0);
      stage.scatter(60, () => ember({ x: between(-330, 330), y: between(-190, 60) }, "#ff8a2b", { life: between(1, 2.2) }));
    });
    for (const tile of stage.tiles) if (tile.far < GLOWS) stage.later(tile.far * 0.6, () => tile.charge("#ff7a1a", 0.6));
  }
};

/** `part`: how far they have opened, 0 to 1. */
function openWings(stage: SlamStage, part: number): void {
  const { between, ember } = stage.make;
  const open = 1 - (1 - Math.min(1, part * 1.3)) ** 3;
  for (const side of [-1, 1] as const) stage.scatter(17, () => flame(stage, side, open));
  // The body, between them.
  stage.scatter(4, () =>
    ember({ x: between(-26, 26), y: 20 }, between(0, 1) < 0.5 ? "#ffe39a" : "#ff7a1a", { vx: between(-30, 30), vy: between(-560, -260), gravity: 0, drag: 0.97, size: between(14, 30), life: between(0.35, 0.7), sway: 0 })
  );
}

/** One flame of a wing: `along` it, from the tile to its tip, and `under` its upper edge, where the feathers end. */
function flame({ make: { between, ember } }: SlamStage, side: -1 | 1, open: number): Particle {
  const [along, under] = [between(0, 1) ** 0.8, between(0, 1) ** 1.5];
  const feather = 0.72 + 0.28 * Math.abs(Math.sin(along * 15));
  const at = {
    x: side * (24 + along * 370 * open + under * 30),
    y: 20 - Math.sin(along * 2.35) * 255 * open + along * along * 60 * open + under * (70 + 130 * Math.sin(along * 3)) * feather * open
  };
  const color = under < 0.22 && along < 0.75 ? "#ffc24d" : under < 0.6 ? "#ff7a18" : "#e8300c";
  return ember(at, color, { vx: side * between(20, 120), vy: between(-150, -20), gravity: -90, drag: 0.965, size: between(24, 50) * (1.15 - along * 0.45) * (1 - under * 0.3), life: between(0.4, 0.8) });
}
