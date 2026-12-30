import { breath, crown, edgeOfLight, loadStones, SHORT, WHOLE, type Form } from "../../crystal/slamPicture";
import { flightOf } from "../throw";
import { BEFORE_MS, type SlamFx, type SlamStage } from "./slamFx";

/** The tile hangs for so long while the table draws breath. */
const AIR_MS = 230;
const BREATH_MS = flightOf(AIR_MS) - BEFORE_MS;
const LIGHT = { color: "#d6baff", brightness: 0.7 } as const;
/** The crown carries its tile, which is seen by this part larger. */
const CARRIED = 0.17;
const TREMBLES_EVERY_MS = 1000 / 60;

/** The strike, the crown, and the way of all of it back into the tile. */
function rise(stage: SlamStage, form: Form): void {
  stage.shake(0.8);
  stage.blast(1.35, 1400, 1.7);
  stage.mark(crown(stage, form));
  stage.mark(edgeOfLight(stage, form));
  stage.carry(CARRIED);
  stage.later(form.back + 40, () => stage.carry(0));
}

/** For all other tiles: the strike and the crown, on a table that stays light. */
const short: SlamFx = {
  light: LIGHT,
  load: loadStones,
  sounds: { strike: "slamStrike", lastsMs: SHORT.ends, shortMs: SHORT.ends },
  strike: (stage) => rise(stage, SHORT)
};

/** The table draws breath and cracks, a crown of crystals breaks out from under the tile and carries it, sapphires and emeralds run along the cracks, and all of it falls back into the tile. */
export const crystal: SlamFx = {
  air: AIR_MS,
  stop: 80,
  light: LIGHT,
  load: loadStones,
  sounds: { before: "slamBreath", strike: "slamStrike", shortMs: 1_330 },
  before(stage) {
    stage.shade(1);
    stage.pull(0.1);
    stage.mark(breath(stage, BREATH_MS));
    for (let ms = 0; ms < BREATH_MS; ms += TREMBLES_EVERY_MS) stage.later(ms, () => stage.tremble(0.28 * (ms / BREATH_MS)));
  },
  strike(stage) {
    rise(stage, WHOLE);
    stage.later(WHOLE.back - 60, () => stage.shade(0));
    stage.later(WHOLE.back, () => {
      stage.flash({ ...LIGHT, brightness: 0.5 });
      stage.shake(0.5);
    });
  },
  short
};
