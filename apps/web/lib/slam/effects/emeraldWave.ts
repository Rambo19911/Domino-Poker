import { ring } from "../particles";
import type { SlamFx } from "./slamFx";

/** Three waves of light over the table; the tiles rise as each reaches them. */
export const emeraldWave: SlamFx = {
  light: { color: "#6ef2cf", brightness: 0.35 },
  strike({ make: { between, angle, spark, ember }, ...stage }) {
    stage.shake(0.42);
    [0, 110, 230].forEach((ms, wave) => stage.later(ms, () => stage.mark(ring("#4dffd0", { speed: 820 - wave * 110, width: 34 - wave * 8, life: 1.05 }))));
    stage.blast(0.62, 820, 1.5);
    stage.scatter(70, () => spark({ x: between(-30, 30), y: between(-50, 50) }, angle(), between(180, 620), between(0, 1) < 0.3 ? "#ffffff" : "#3df0bd", { gravity: 500, size: between(1.5, 3.6) }));
    stage.scatter(26, () => ember({ x: between(-150, 150), y: between(-90, 90) }, "#2ee6b6"));
  }
};
