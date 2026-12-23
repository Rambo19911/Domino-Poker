import { ring } from "../../slam/particles";
import type { VictoryFx } from "./victoryFx";

/** For a winner who wears no effect: a short golden shimmer round the avatar. */
export const plain: VictoryFx = {
  id: "plain",
  ms: 1_500,
  pace: 1,
  stillAt: 500,
  begin({ make: { between, angle, ember }, later, mark, scatter }) {
    // As the avatar has come down.
    later(260, () => mark(ring("#ffd873", { speed: 330, width: 9, life: 0.75 })));
    scatter(90, () => {
      const [towards, far] = [angle(), between(84, 150)];
      return ember({ x: Math.cos(towards) * far, y: Math.sin(towards) * far }, "#ffd873", { vx: Math.cos(towards) * 40, vy: between(-110, -30), size: between(3, 9), life: between(0.7, 1.45) });
    });
  }
};
