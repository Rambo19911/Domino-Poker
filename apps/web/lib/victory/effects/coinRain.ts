import { loadCoins } from "../../slam/coin";
import { ring } from "../../slam/particles";
import { SHOWN_MS, type VictoryFx } from "./victoryFx";

const WAVES = 84;
const WAVE_MS = 44;

/** Gold coins burst from behind the winner and rain down all round, each turning, and bounce on the ground. */
export const coinRain: VictoryFx = {
  id: "victory.coin-rain",
  ms: SHOWN_MS,
  pace: 1.15,
  stillAt: 1_450,
  load: loadCoins,
  begin({ make: { between, coin, ember, spark, angle }, edges, now, endsAt, later, mark, flash, shake, scatter }) {
    const { left, right, top, bottom } = edges;
    /** The ground lies nearer to the eye at the bottom of the picture. */
    const ground = (): number => between(bottom - 0.24 * (bottom - top), bottom - 18);
    /** All of them are seen until the end, and go out together with it. */
    const life = (): number => ((endsAt - now()) / 1000) * between(1, 1.12);
    flash({ color: "#ffd873", brightness: 0.2 });
    shake(0.3);
    mark(ring("#ffd873", { speed: 900, width: 22, life: 0.8 }));
    scatter(60, () => spark({ x: 0, y: 0 }, angle(), between(260, 820), between(0, 1) < 0.5 ? "#ffe9a8" : "#ffc94d", { gravity: 300, drag: 0.97, life: between(0.6, 1.2) }));
    later(40, () => scatter(84, () => coin({ x: between(-50, 50), y: between(-40, 40) }, between(-620, 620) * Math.min(1, right / 480), between(-1_000, -380), { life: life(), floor: ground() })));
    for (let wave = 0; wave < WAVES; wave++) {
      later(wave * WAVE_MS, () => scatter(4.4, () => coin({ x: between(left - 20, right + 20), y: top - 50 }, between(-60, 60), between(120, 420), { life: life(), floor: ground() })));
      later(wave * WAVE_MS, () => scatter(1, () => ember({ x: between(left, right), y: between(top, bottom) }, "#ffe9a8", { size: between(2, 6) })));
    }
  }
};
