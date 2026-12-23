import { FULL, glow, ring, type Mark } from "../../slam/particles";
import { SHOWN_MS, type VictoryFx, type VictoryStage } from "./victoryFx";

const COLORS = [["#2ee6b6", "#d9fff3"], ["#ffd166", "#fff3c4"], ["#4de8ff", "#ffffff"], ["#7dffb0", "#ffd166"]] as const;
const FLIGHT_MS = 620;
/** Between two sparks of a rocket's trail. */
const TRAIL_MS = 14;
/** A picture narrower than this has no room for the bursts beside the winner: they are over and under. */
const WIDE = 700;

/** Rockets go up on both sides of the winner and burst in emerald, gold and aqua. */
export const fireworks: VictoryFx = {
  id: "victory.fireworks",
  ms: SHOWN_MS,
  pace: 1.15,
  stillAt: 1_850,
  begin: (stage) => launchRockets(stage, { count: 17, gapMs: 260, afterMs: 0 })
};

/** One after the other, the last with more in it. They must have burst before the winner is taken off the screen. */
export function launchRockets(stage: VictoryStage, { count, gapMs, afterMs }: { readonly count: number; readonly gapMs: number; readonly afterMs: number }): void {
  const { between } = stage.make;
  for (let nth = 0; nth < count; nth++) stage.later(afterMs + nth * gapMs + (nth === 0 ? 0 : between(0, 80)), () => launch(stage, nth, nth === count - 1));
}

interface Spot {
  readonly x: number;
  readonly y: number;
}

/** One side after the other, so that they fill the sky evenly. */
function spotOf({ make: { between }, edges: { right, top, bottom } }: VictoryStage, nth: number): Spot {
  const side = nth % 2 === 0 ? -1 : 1;
  if (right * 2 < WIDE) return { x: side * between(30, right - 50), y: nth % 3 === 2 ? between(bottom - 260, bottom - 130) : between(top + 70, Math.min(-170, top + 330)) };
  return { x: side * between(230, right - 110), y: between(top + 90, 10) };
}

function launch(stage: VictoryStage, nth: number, isLast: boolean): void {
  const { make: { between, ember }, edges, later, mark, scatter } = stage;
  const to = spotOf(stage, nth);
  const from = { x: to.x + between(-90, 90), y: edges.bottom + 20 };
  const [color] = COLORS[nth % COLORS.length]!;
  /** It slows down as it rises. */
  const at = (part: number): Spot => {
    const up = 1 - (1 - part) ** 3;
    return { x: from.x + (to.x - from.x) * up, y: from.y + (to.y - from.y) * up };
  };
  mark(head(at, color));
  for (let ms = 0; ms < FLIGHT_MS; ms += TRAIL_MS) {
    later(ms, () => scatter(1.6, () => ember(at(ms / FLIGHT_MS), color, { size: between(3, 7), life: 0.45, vy: between(20, 90) })));
  }
  later(FLIGHT_MS, () => burst(stage, to, nth, isLast));
}

const head = (at: (part: number) => Spot, color: string): Mark => ({
  age: 0,
  life: FLIGHT_MS / 1000,
  draw: (pen, part) => {
    const { x, y } = at(part);
    glow(pen, x, y, 13, color, 1);
    glow(pen, x, y, 5, "#ffffff", 1);
  }
});

function burst({ make: { between, spark }, edges, now, endsAt, mark, flash, shake, scatter }: VictoryStage, { x, y }: Spot, nth: number, isLast: boolean): void {
  const [color, light] = COLORS[nth % COLORS.length]!;
  const spread = edges.right * 2 < WIDE ? 0.72 : 1;
  /** The last ones go out with the end, and are not cut short by it. */
  const left = (endsAt - now()) / 1000;
  flash({ color, brightness: 0.11 });
  shake(0.12);
  mark(skyLight(x, y, color));
  mark(moved(ring(color, { speed: 700 * spread, width: 8, life: 0.4 }), x, y));
  scatter(isLast ? 260 : 168, (one, of) => {
    // Four shells, one in another.
    const speed = ((one % 4) + 1) * 135 * between(0.85, 1.15) * spread * (isLast ? 1.2 : 1);
    return spark({ x, y }, (one / of) * FULL * 9, speed, between(0, 1) < 0.25 ? light : color, { gravity: 210, drag: 0.968, life: Math.min(left, between(1, 1.9)), size: between(1.6, 3.4), flickers: between(0, 1) < 0.35, tail: 0.085 });
  });
}

/** The burst lights up the sky round it. */
const skyLight = (x: number, y: number, color: string): Mark => ({
  age: 0,
  life: 0.55,
  draw: (pen, part) => {
    glow(pen, x, y, 210 - 40 * part, color, (1 - part) ** 2 * 0.55);
    glow(pen, x, y, 74 * (1 - Math.min(1, part * 2.4)), "#ffffff", 1);
  }
});

const moved = (mark: Mark, x: number, y: number): Mark => ({
  ...mark,
  draw: (pen, part, age) => {
    pen.save();
    pen.translate(x, y);
    mark.draw(pen, part, age);
    pen.restore();
  }
});
