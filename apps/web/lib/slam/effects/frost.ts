import { ice, type Spike } from "../marks";
import { FULL, ring } from "../particles";
import type { SlamFx } from "./slamFx";

const SPIKES = 30;
/** Tiles this near freeze. */
const FREEZES = 300;
const BREAKS_AFTER_MS = 760;

/** Ice shoots out over the table, everything stands still, and then it breaks. */
export const frost: SlamFx = {
  light: { color: "#bdf1ff", brightness: 0.45 },
  strike({ make: { between, ember, splinter }, ...stage }) {
    stage.shake(0.3);
    const spikes = Array.from({ length: SPIKES }, (_, nth): Spike => ({ angle: (nth / SPIKES) * FULL + between(-0.09, 0.09), length: between(95, 290) * (0.7 + 0.4 * stage.power), width: between(9, 24), delay: between(0, 0.13) }));
    stage.mark(ice(spikes, BREAKS_AFTER_MS / 1000));
    for (const tile of stage.tiles) {
      if (tile.far < FREEZES) {
        stage.later(tile.far * 0.5, () => {
          tile.charge("#8fe4ff", 0.75);
          tile.freeze();
        });
      }
    }
    stage.scatter(46, () => ember({ x: between(-240, 240), y: between(-170, 170) }, "#d9f8ff", { vy: between(-50, -10) }));
    stage.later(BREAKS_AFTER_MS, () => {
      stage.flash({ color: "#ffffff", brightness: 0.55 });
      stage.shake(0.72);
      for (const tile of stage.tiles) tile.thaw();
      stage.blast(0.8, 1500, 1.3);
      stage.scatter(SPIKES * 4, () => {
        const { angle, length } = spikes[Math.floor(between(0, SPIKES)) % SPIKES]!;
        const away = between(0.2, 1) * length;
        return splinter({ x: Math.cos(angle) * away, y: Math.sin(angle) * away }, angle + between(-0.5, 0.5), between(180, 760), "#c9f5ff");
      });
      stage.mark(ring("#c9f5ff", { speed: 1200, width: 16, life: 0.55 }));
    });
  }
};
