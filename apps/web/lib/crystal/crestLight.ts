import { CREST_COLOURS, enamel, FIGURE_AT, fitted, laidOver, LAUREL_AT, type CrestDesign, type CrestLayers, type Picture } from "@domino-poker/shared";

/**
 * A crest made of light, as the hologram on a table shows it: its laurel, field, frame and figure apart from one another. They
 * are made of the parts of the crest itself, so that every crest a team can choose has its hologram, and none a file of its own.
 */
export interface CrestLight {
  /** Null: the crest stands in none. */
  readonly laurel: Picture | null;
  readonly field: Picture;
  readonly frame: Picture;
  readonly figure: Picture;
}

/** The colour of the lamp under it, from the dark of a relief to its ridges. */
const LAMP = [
  [0, [42, 14, 120]],
  [0.35, [118, 58, 236]],
  [0.7, [196, 148, 255]],
  [1, [252, 240, 255]]
] as const;

function lampAt(strength: number, colour: 0 | 1 | 2): number {
  const next = Math.max(1, LAMP.findIndex(([at]) => at >= strength));
  const [[from, before], [to, after]] = [LAMP[next - 1]!, LAMP[next]!];
  return before[colour] + ((after[colour] - before[colour]) * (strength - from)) / (to - from);
}

interface Light {
  /** How much is covered where the picture is darkest, and where it is brightest: through its shadows the table is seen. */
  readonly least: number;
  readonly most: number;
  /** How much is left of its own colour; the rest is the lamp's. */
  readonly own: number;
  /** How strongly it shines. */
  readonly bright: number;
}

export function asLight({ width, height, data }: Picture, { least, most, own, bright }: Light): Picture {
  const lit = new Uint8ClampedArray(data.length);
  for (let at = 0; at < data.length; at += 4) {
    const cover = data[at + 3]!;
    if (cover === 0) continue;
    const lightness = (0.35 * data[at]! + 0.5 * data[at + 1]! + 0.15 * data[at + 2]!) / 255;
    const strength = Math.min(1, lightness * bright) ** 0.85;
    for (const colour of [0, 1, 2] as const) lit[at + colour] = (data[at + colour]! * bright + 16) * own + lampAt(strength, colour) * (1 - own);
    lit[at + 3] = cover * (least + (most - least) * strength);
  }
  return { width, height, data: lit };
}

/** The picture by itself, where it stands in one of `side` points: `place` has its middle and its width in parts of that. */
function placed(picture: Picture, side: number, { x, y, side: part }: typeof LAUREL_AT): Picture {
  const wide = Math.round(part * side);
  const nothing: Picture = { width: side, height: side, data: new Uint8ClampedArray(side * side * 4) };
  return laidOver(nothing, fitted(picture, wide), Math.round(x * side - wide / 2), Math.round(y * side - wide / 2));
}

/** Some 50 to 150 ms of work, in steps between which the page goes on. Null: `isOver` said meanwhile that nobody waits for it. */
export async function crestLight({ shield, pattern, frame, figure, laurel }: CrestLayers<Picture>, design: CrestDesign, isOver: () => boolean): Promise<CrestLight | null> {
  const side = shield.light.width;
  const inLaurel = (picture: Picture): Picture => (laurel === null ? picture : placed(picture, side, LAUREL_AT));
  const steps = {
    laurel: () => laurel && asLight(laurel, { least: 0.3, most: 0.95, own: 0.55, bright: 1.5 }),
    field: () => asLight(inLaurel(enamel(shield, pattern, CREST_COLOURS[design.ground], CREST_COLOURS[design.accent])), { least: 0.34, most: 0.86, own: 0.86, bright: 1.6 }),
    frame: () => asLight(inLaurel(frame), { least: 0.1, most: 1, own: 0.5, bright: 1.35 }),
    figure: () => asLight(inLaurel(placed(figure, side, FIGURE_AT[design.shield])), { least: 0.12, most: 1, own: 0.55, bright: 1.38 })
  };
  const made: Partial<Record<keyof CrestLight, Picture | null>> = {};
  for (const [part, make] of Object.entries(steps)) {
    made[part as keyof CrestLight] = make();
    await new Promise((go) => setTimeout(go));
    if (isOver()) return null;
  }
  return made as CrestLight;
}
