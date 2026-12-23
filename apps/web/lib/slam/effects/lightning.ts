import { bolt, cracks } from "../marks";
import type { SlamFx, SlamStage } from "./slamFx";

/** Only tiles this near are struck from the slammed one. */
const REACHES = 480;

/** Three strikes from the sky, each of which jumps on to the tiles around; the table cracks. */
export const lightning: SlamFx = {
  air: 60,
  light: { color: "#e8f7ff", brightness: 0.8 },
  before: ({ shade }) => shade(0.75),
  strike(stage) {
    strikeOnce(stage, 0);
    stage.later(130, () => strikeAgain(stage));
    stage.later(310, () => strikeAgain(stage));
    stage.later(520, () => jumpOver(stage));
    stage.later(900, () => stage.shade(0));
    stage.mark(cracks(stage.make));
  }
};

/** Goes on from the slammed tile to the one it turns up, wherever that lies. */
function jumpOver({ hit, later, mark, make }: SlamStage): void {
  const tile = hit();
  if (tile === null) return;
  for (const nth of [0, 1, 2]) later(nth * 90, () => mark(bolt(make, { x: 0, y: 0 }, tile.at(), { width: 6 - nth, life: 0.32, rough: 60, times: 6 })));
  tile.charge("#7fdcff", 1);
  tile.kick(0, 0, 0, 7);
  later(150, tile.turn);
}

function strikeAgain(stage: SlamStage): void {
  stage.flash({ color: "#8fd0ff", brightness: 0.18 });
  strikeOnce(stage, 1);
}

/** `nth`: the first is the hardest. */
function strikeOnce(stage: SlamStage, nth: 0 | 1): void {
  const { make, power, sky } = stage;
  const { between, angle, spark } = make;
  stage.shake([0.8, 0.4][nth]!, between(-0.6, 0.6));
  for (let bolts = [2, 1][nth]!; bolts > 0; bolts--) {
    stage.mark(bolt(make, { x: between(-260, 260), y: sky }, { x: between(-14, 14), y: -60 }, { width: [9, 5][nth]!, life: 0.34, rough: 95, times: 6 }));
  }
  for (const tile of stage.tiles) {
    if (tile.far >= REACHES || between(0, 1) >= [0.95, 0.55][nth]!) continue;
    stage.later(tile.far * 0.12, () => {
      stage.mark(bolt(make, { x: 0, y: 0 }, tile.at(), { width: 3.4, life: 0.26, rough: 46, times: 5 }));
      tile.charge("#7fdcff", 1);
      tile.kick(between(-150, 150) * power, between(-150, 150) * power, between(-300, 300) * power, 4.6 * power);
    });
  }
  stage.scatter([90, 40][nth]!, () => spark({ x: 0, y: between(-60, 60) }, angle(), between(300, 1000), between(0, 1) < 0.5 ? "#dff6ff" : "#59c8ff", { gravity: 700, life: between(0.25, 0.6) }));
}
