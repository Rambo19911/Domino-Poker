import { ring } from "../particles";
import type { SlamFx } from "./slamFx";

/** Sparks fly off the tile's edges and bounce on the table, and two more bursts follow. */
export const goldenSparks: SlamFx = {
  light: { color: "#ffd873", brightness: 0.5 },
  strike({ make: { between, angle, oneOf, spark, ember }, ...stage }) {
    stage.shake(0.5);
    stage.blast(0.55);
    stage.mark(ring("#ffcf5c", { speed: 1300, width: 12, life: 0.4 }));
    stage.scatter(230, () => {
      const at = angle();
      return spark({ x: Math.cos(at) * 38, y: Math.sin(at) * 66 }, at + between(-0.3, 0.3), between(250, 1150), oneOf(["#ffd166", "#ff9f1c", "#fff3c4"]), { gravity: 1500, drag: 0.982, floor: between(60, 330), life: between(0.7, 1.6) });
    });
    for (const ms of [140, 260]) {
      stage.later(ms, () => stage.scatter(45, () => spark({ x: between(-40, 40), y: between(-70, 70) }, -Math.PI / 2 + between(-0.9, 0.9), between(300, 800), "#ffe08a", { gravity: 1300, floor: between(80, 300) })));
    }
    stage.scatter(40, () => ember({ x: between(-60, 60), y: between(-60, 60) }, "#ffb02e"));
  }
};
