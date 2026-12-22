import { galaxy, portal } from "../marks";
import { ring } from "../particles";
import { HANG_MS, LIFT_MS, LONGEST_AIR_MS } from "../throw";
import { BEFORE_MS, type SlamFx } from "./slamFx";

const LIGHTS = ["#a774ff", "#4de8ff", "#ff7ae0"] as const;
const RINGS = [
  { color: "#b18cff", speed: 1500, width: 44 },
  { color: "#4de8ff", speed: 1050, width: 26 },
  { color: "#ff7ae0", speed: 760, width: 16 }
] as const;
/** How often the portal draws lights in: once in a picture. */
const DRAWS_EVERY_MS = 1000 / 60;

/** A portal opens under the tile as it hangs and draws everything in; the strike throws it all out. */
export const nebula: SlamFx = {
  air: LONGEST_AIR_MS,
  stop: 95,
  light: { color: "#e6d4ff", brightness: 1 },
  before({ make, ...stage }) {
    stage.shade(1);
    stage.mark(portal());
    stage.pull();
    const hang = HANG_MS + LONGEST_AIR_MS;
    for (let ms = 0; ms < hang; ms += DRAWS_EVERY_MS) {
      stage.later(LIFT_MS - BEFORE_MS + ms, () => {
        stage.scatter(7, () => make.drawn(make.oneOf(LIGHTS)));
        stage.tremble((0.32 * ms) / hang);
      });
    }
  },
  strike({ make: { between, angle, oneOf, spark }, ...stage }) {
    stage.shake(1.1);
    stage.blast(1.35, 1400, 1.8);
    RINGS.forEach(({ color, speed, width }, nth) => stage.later(nth * 60, () => stage.mark(ring(color, { speed, width, life: 0.95 }))));
    stage.scatter(260, () => spark({ x: 0, y: 0 }, angle(), between(250, 1300), oneOf([...LIGHTS, "#ffffff"]), { gravity: 0, drag: 0.955, life: between(0.6, 1.5), size: between(1.5, 4.4) }));
    stage.mark(galaxy());
    stage.later(260, () => stage.shade(0));
  }
};
