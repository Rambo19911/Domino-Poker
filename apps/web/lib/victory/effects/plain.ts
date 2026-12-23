import { ring } from "../../slam/particles";
import { SHOWN_MS, type VictoryFx } from "./victoryFx";

/** Between two small swarms of embers, and how long before the end the last of them comes. */
const SWARM_MS = 90;
const LAST_MS = 1_300;

/** For a winner who wears no effect: a golden shimmer that rises round the avatar. */
export const plain: VictoryFx = {
  id: "plain",
  ms: SHOWN_MS,
  pace: 1,
  stillAt: 500,
  begin({ make: { between, angle, ember }, endsAt, later, mark, scatter }) {
    const shimmer = () => {
      const [towards, far] = [angle(), between(84, 150)];
      return ember({ x: Math.cos(towards) * far, y: Math.sin(towards) * far }, "#ffd873", { vx: Math.cos(towards) * 40, vy: between(-110, -30), size: between(3, 9), life: between(0.7, 1.45) });
    };
    // As the avatar has come down.
    later(260, () => mark(ring("#ffd873", { speed: 330, width: 9, life: 0.75 })));
    scatter(90, shimmer);
    for (let ms = 500; ms <= endsAt - LAST_MS; ms += SWARM_MS) later(ms, () => scatter(4, shimmer));
  }
};
