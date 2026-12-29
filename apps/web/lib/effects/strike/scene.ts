import { clamp, part } from "../../parcels/curves";
import type { Card, Field, List } from "./card";
import { COINS, coinsOf, drawCoins } from "./coins";
import { drawLiquid, DROP, levelOf, MOST_DROPS } from "./liquid";
import { GLOW_ROOM, type Metal } from "./metal";
import { crestAt, flashAt, mix, MOMENTS, since, soft, type CrestPose } from "./moments";
import { FIRE, Pieces, type Tone } from "./pieces";
import { Rows } from "./rows";
import { SHEET, type Cut } from "./sheet";
import { drawBreath, drawEmbers, drawFlash, drawSkids, drawStrikes, drawTongues } from "./sparks";
import { kettleOf, type Stage } from "./stage";

/** What the scene is made of, for one crest. */
export interface Props {
  readonly sheet: HTMLImageElement;
  /** The hall it is played in, or the stand alone. */
  readonly hall: HTMLImageElement;
  readonly metal: Metal;
  /** The finished crest. */
  readonly whole: ImageData;
  /** The light of its colour. */
  readonly tone: Tone;
}

const { flows, strike, step, lands } = MOMENTS;
const MOST_PIECES = 2_600;
/** So thick is the crest, in parts of its side, and drawn in so many slices. */
const THICK = 0.044;
const SLICES = 9;
const PARTS = [0, 1, 2, 3] as const;
/** The finished crest of the page lies under the one that is drawn here, and takes its place while a light goes over it. */
const GIVEN_OVER = { from: lands + 0.3, to: lands + 0.6 } as const;

const EMBERS: Tone = [1, 0.78, 0.4];
const LAMP: Tone = [1, 0.62, 0.26];

/** One colour with some of another in it. */
const tinted = (tone: Tone, other: Tone, share: number, by = 1): Tone => [mix(tone[0], other[0], share) * by, mix(tone[1], other[1], share) * by, mix(tone[2], other[2], share) * by];
const times = (tone: Tone, by: number): Tone => tinted(tone, tone, 0, by);

/** A piece of the sheet as a picture of its own. */
function cutOut(sheet: HTMLImageElement, [x, y, width, height]: Cut): HTMLCanvasElement {
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  canvas.getContext("2d")!.drawImage(sheet, x, y, width, height, 0, 0, width, height);
  return canvas;
}

function picturesOf(card: Card, { sheet, hall, metal, whole }: Props) {
  return {
    sheet: card.picture(sheet, { isShrunk: true }),
    bath: card.picture(cutOut(sheet, SHEET.molten), { isEndless: true, isShrunk: true }),
    stream: card.picture(cutOut(sheet, SHEET.stream), { isEndless: true, isShrunk: true }),
    mark: card.picture(cutOut(sheet, SHEET.mark), { isShrunk: true }),
    hall: card.picture(hall),
    crest: card.picture(whole, { isShrunk: true }),
    relief: card.numbers(metal.relief, metal.side),
    cover: card.numbers(metal.cover, metal.side),
    outline: card.numbers(metal.outline, metal.side),
    glow: card.numbers(metal.glow, metal.glowSide)
  };
}

/** Draws any moment of the scene, from the back to the front. It knows nothing of the moment before. */
export class Scene {
  private readonly pictures: ReturnType<typeof picturesOf>;
  private readonly tone: Tone;
  private readonly coins = coinsOf(COINS);
  private readonly pieces = new Pieces(MOST_PIECES);
  private readonly drops = new Rows(DROP, MOST_DROPS);
  private readonly flying: List;
  private readonly liquid: List;
  private field: Field;

  /** `width`, `height`: of what it is drawn on, in points of the screen. */
  constructor(
    private readonly card: Card,
    props: Props,
    width: number,
    height: number
  ) {
    this.pictures = picturesOf(card, props);
    this.tone = props.tone;
    this.flying = card.list(this.pieces.rows);
    this.liquid = card.list(this.drops);
    this.field = this.half(width, height);
  }

  /** It is drawn on a canvas of another size. */
  fit(width: number, height: number): void {
    this.card.forget(this.field);
    this.field = this.half(width, height);
  }

  /** What is soft is drawn at half the size. */
  private half(width: number, height: number): Field {
    return this.card.field(Math.ceil(width / 2), Math.ceil(height / 2));
  }

  draw(stage: Stage, time: number): void {
    const { card } = this;
    card.begin(null);
    card.clear();
    this.light(stage, time);
    this.floor(stage, time);
    if (time < strike) this.melting(stage, time);
    else this.struck(stage, time);
    this.fly(stage, () => {
      drawCoins(this.pieces, this.coins, stage, time, true);
      drawBreath(this.pieces, stage, time);
      drawStrikes(this.pieces, stage, time);
      drawSkids(this.pieces, stage, time);
      drawEmbers(this.pieces, stage, time);
      drawFlash(this.pieces, stage, time, flashAt(time));
    });
  }

  /** The gold comes, and the outline is filled with it. */
  private melting(stage: Stage, time: number): void {
    const { card, pictures } = this;
    this.fly(stage, () => drawCoins(this.pieces, this.coins, stage, time, false));
    const waits = soft(time, 0.12, 0.5) * (1 - soft(time, 1.3, strike));
    card.draw("waiting", { ...this.plate(stage), u_outline: pictures.outline, u_line: 0.9 * waits * (1 - 0.6 * soft(time, 0.8, 1.2)), u_glass: 0.42 * waits, u_time: time });
    this.halo(stage, 0, times(FIRE, 0.75 * soft(time, flows + 0.2, 1.4)));
    this.gold(stage, time);
    // The crest that was chosen goes, and will be struck out of the metal.
    const seen = 1 - soft(time, 0, 0.22);
    if (seen > 0) card.draw("whole", { ...this.placed(stage, { up: 0, turn: 0, lean: 0, size: 1 }), u_crest: pictures.crest, u_seen: seen });
  }

  /** The crest is there. */
  private struck(stage: Stage, time: number): void {
    const pose = crestAt(time);
    this.fly(stage, () => drawTongues(this.pieces, stage, time));
    this.halo(stage, pose.up, times(FIRE, 1.5 * since(time, strike, 0.4) * Math.abs(Math.cos(pose.turn))));
    this.halo(stage, pose.up, tinted(this.tone, EMBERS, 0.3, 0.6 * soft(time, 2.4, 2.75) * (1 + 1.2 * since(time, lands, 0.25))));
    this.crest(stage, time, pose);
  }

  private fly({ width, height }: Stage, fill: () => void): void {
    this.pieces.rows.clear();
    fill();
    this.card.drawAll("pieces", this.flying, { u_screen: [width, height], u_sheet: this.pictures.sheet, u_sheetSize: SHEET.size });
  }

  /** The crest's square, `wide` times as large, and `up` over its place. */
  private plate({ width, height, crest: { x, y, side } }: Stage, up = 0, wide = 1) {
    return { u_screen: [width, height], u_box: [x - (side * wide) / 2, y - up * side - (side * wide) / 2, side * wide, side * wide] };
  }

  private placed({ width, height, crest: { x, y, side } }: Stage, { up, turn, lean, size }: CrestPose) {
    return { u_screen: [width, height], u_place: [x, y - up * side, side * size], u_pose: [turn, lean], u_deep: 0 };
  }

  private halo(stage: Stage, up: number, tone: Tone): void {
    if (Math.max(...tone) > 0) this.card.draw("halo", { ...this.plate(stage, up, GLOW_ROOM), u_glow: this.pictures.glow, u_tone: tone });
  }

  /** What is liquid: first how thick it is everywhere, and then that as metal. */
  private gold(stage: Stage, time: number): void {
    if (time < 0.3) return;
    const { card, pictures, field } = this;
    const { width, height, crest, top } = stage;
    const { x, y, side } = crest;
    this.drops.clear();
    drawLiquid(this.drops, this.coins, stage, time);
    card.begin(field);
    card.drawAll("drops", this.liquid, { u_screen: [width, height] });
    if (time > flows + 0.1) card.draw("fill", { ...this.plate(stage), u_outline: pictures.outline, u_level: (levelOf(stage, time) - y) / side + 0.5, u_time: time, u_wave: 1 - soft(time, 1.3, 1.42) });
    card.begin(null);
    card.draw("liquid", {
      u_screen: [width, height],
      u_box: [x - side, top - 0.6 * side, 2 * side, 1.75 * side],
      u_field: field.picture,
      u_bath: pictures.bath,
      u_stream: pictures.stream,
      u_middle: [x, y],
      u_side: side,
      u_time: time
    });
  }

  private crest(stage: Stage, time: number, pose: CrestPose): void {
    const { card, pictures } = this;
    const seen = 1 - soft(time, GIVEN_OVER.from, GIVEN_OVER.to);
    if (seen < 1) card.erase("whole", { ...this.placed(stage, pose), u_crest: pictures.crest, u_seen: 1 });
    if (seen === 0) return;
    const heat = Math.min(1, 1.1 * since(time, strike, 0.46)) * (1 - soft(time, 2.35, 3.1));
    const isTurnedAway = Math.cos(pose.turn) < 0;
    const place = { ...this.placed(stage, pose), u_seen: seen };
    const metal = { ...place, u_relief: pictures.relief, u_cover: pictures.cover, u_outline: pictures.outline, u_bath: pictures.bath, u_heat: heat, u_time: time };
    this.rim(pose, isTurnedAway, { ...place, u_outline: pictures.outline, u_heat: heat });
    if (isTurnedAway) return card.draw("back", { ...metal, u_deep: THICK });
    card.draw("face", {
      ...metal,
      u_crest: pictures.crest,
      u_in: PARTS.map((nth) => (nth === 0 ? 1 : part(time, strike + nth * step - 0.07, strike + nth * step))),
      u_warm: PARTS.map((nth) => since(time, strike + nth * step, 0.2)),
      u_paint: 1.5 * soft(time, strike + 0.42, 2.42),
      u_sweep: mix(-0.4, 1.9, part(time, lands + 0.06, lands + 0.62)),
      u_tone: this.tone
    });
  }

  /** Its slices, from the farthest to the nearest. Seen from the front there are none. */
  private rim({ turn, lean }: CrestPose, isTurnedAway: boolean, values: Parameters<Card["draw"]>[1]): void {
    if (Math.max(Math.abs(Math.sin(turn)), Math.abs(lean)) <= 0.02) return;
    for (let nth = 0; nth < SLICES; nth += 1) this.card.draw("rim", { ...values, u_deep: (THICK * (isTurnedAway ? nth : SLICES - 1 - nth)) / (SLICES - 1) });
  }

  /** All that shines in the hall, and how dark it is otherwise. */
  private light(stage: Stage, time: number): void {
    const { width, height, crest, marble, hall, hasWalls } = stage;
    const { x, y, side } = crest;
    const kettle = kettleOf(stage);
    const own = tinted(this.tone, [1, 0.8, 0.5], 0.2, 1.1);
    const hot = soft(time, 0.35, 1.3) * (time < strike ? 1 : since(time, strike, 0.5)) * (1 + 0.07 * Math.sin(time * 31) * Math.sin(time * 17));
    const stays = soft(time, lands, lands + 0.3);
    const struck = time - strike;
    const landed = time - lands;
    this.card.draw("light", {
      u_screen: [width, height],
      u_box: [0, 0, width, height],
      u_hall: this.pictures.hall,
      u_hallBox: [hall.x, hall.y, hall.width, hall.height],
      u_walls: hasWalls ? 1 : 0,
      u_time: time,
      u_side: side,
      u_dim: 0.58 * soft(time, 0, 0.45) * (1 - soft(time, 2.7, 3.7)) * (1 - 0.6 * since(time, strike, 0.2)),
      // The melt, the blow, the landing, and the light of the team.
      u_lamp: [
        ...[mix(kettle.x, x, 0.5), mix(kettle.y, y, soft(time, 0.8, 1.3)), side * 1.15, 2.6 * hot],
        ...[x, y, side * 2.6, 7.5 * since(time, strike, 0.13) + 2.6 * since(time, strike, 0.6)],
        ...[marble.x, marble.y, side * 1.7, 1.3 * since(time, lands, 0.12) + 1.1 * soft(time, lands + 0.1, lands + 0.5) * since(time, lands, 0.9)],
        ...[x, y, side * 1.2, 1.15 * stays]
      ],
      u_tone: [...LAMP, 1, 0.66, 0.36, 1, 0.72, 0.42, ...own],
      // The waves of light that go over the walls.
      u_ring: [
        ...[x, y, side * (0.3 + 4.4 * struck), struck < 0 ? 0 : 5 * Math.exp(-struck / 0.42)],
        ...[marble.x, marble.y, side * (0.2 + 3.1 * landed), landed < 0 ? 0 : 6 * Math.exp(-landed / 0.42)]
      ],
      u_ringTone: [1, 0.66, 0.34, ...times(own, 1.15)],
      u_rays: [x, y - crestAt(time).up * side, side * 1.5, time < strike ? 0.25 * soft(time, 0.9, 1.4) : 0.85 * since(time, strike, 0.5) + 0.3 * stays],
      u_raysTone: tinted(own, [1, 0.74, 0.36], time < lands ? 0.8 : 0.35)
    });
  }

  private floor({ width, height, crest: { x, y, side }, marble, foot }: Stage, time: number): void {
    const age = time - lands;
    const isDown = age >= 0;
    this.card.draw("floor", {
      u_screen: [width, height],
      u_box: [marble.x - marble.wide, marble.y - marble.high, 2 * marble.wide, 2 * marble.high],
      u_disc: [marble.x, marble.y, marble.wide, marble.high],
      u_mark: this.pictures.mark,
      u_crest: this.pictures.crest,
      u_mirror: [x - side / 2, y - side / 2, side],
      u_foot: foot,
      u_tone: this.tone,
      u_hot: isDown ? clamp(1.1 * since(time, lands, 0.48)) : 0,
      u_open: isDown ? 1 - (1 - part(age, 0, 0.16)) ** 3 : 0,
      u_ring: isDown ? 1.25 * (1 - (1 - part(age, 0, 0.6)) ** 2.2) : 0,
      u_shade: isDown ? 1 : 0.55 * soft(time, 2.3, lands),
      u_glow: 0.45 * since(time, strike, 0.4) + 0.22 * since(time, lands, 0.2) + (time < strike ? 0.3 * soft(time, flows, 1.3) : 0)
    });
  }
}
