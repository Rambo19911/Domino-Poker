import { halo } from "../slam/halo";
import { FULL, haze, type Mark, type Pen } from "../slam/particles";
import { loadPicture } from "../slam/picture";
import { CRYSTAL_STONES_SHEET } from "../store/shopArt";
import { ALL_SHARDS, bedBreaks, CRACK_WAYS, CROWN_CRYSTALS, CROWN_SHARDS, DUST, GLINTS, GROWN_BEDS, MOTES, RAYS, STONE, TILE, type Crystal, type GrownBed, type Shard, type Spot, type Step } from "./slamGround";
import { SPLINTERS, type Cut } from "./slamStones";

/**
 * How Crystal Slam looks at each moment. Every stone is one rendered picture that moves by itself, so it is as smooth as the
 * screen. Times are in milliseconds from when the slammed tile moves again after its strike.
 */

/** When the stones begin to break, when the last of them is back in the tile, and when nothing is seen any more. */
export interface Form {
  readonly breaks: number;
  readonly back: number;
  readonly ends: number;
  /** All five acts: cracks run over the table and beds of crystals grow on them, and gold rings out at the end. Otherwise the crown is all there is. */
  readonly isWhole: boolean;
}
export const WHOLE: Form = { breaks: 1330, back: 1720, ends: 2350, isWhole: true };
export const SHORT: Form = { breaks: 430, back: 820, ends: 840, isWhole: false };

/** How the slammed tile lies, and how much of what flies on a computer flies here. */
export interface Place {
  readonly lying: boolean;
  readonly share: number;
}

interface Stones {
  readonly sheet: CanvasImageSource;
  /** The splinters alone, as bright as they glow while they fly. */
  readonly splinters: CanvasImageSource;
}
let stones: Stones | null = null;
let loading: Promise<void> | undefined;

/** Asked for before the slam is: until the stones have come, it is light and cracks alone. */
export const loadStones = (): Promise<void> =>
  (loading ??= loadPicture(CRYSTAL_STONES_SHEET).then(
    (sheet) => void (stones = { sheet, splinters: litSplinters(sheet) }),
    // Another slam may have better luck.
    () => void (loading = undefined)
  ));

const SPLINTER = SPLINTERS[0]![2];

function litSplinters(sheet: HTMLImageElement): CanvasImageSource {
  return drawnOnce(SPLINTERS.length * SPLINTER, SPLINTER, (pen) => {
    for (const [operation, seen] of [["source-over", 1], ["lighter", 0.65]] as const) {
      pen.globalCompositeOperation = operation;
      pen.globalAlpha = seen;
      SPLINTERS.forEach(([x, y, width, height], nth) => pen.drawImage(sheet, x, y, width, height, nth * SPLINTER, 0, width, height));
    }
  });
}

function drawnOnce(width: number, height: number, draw: (pen: Pen) => void): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d");
  if (pen !== null) draw(pen);
  return canvas;
}

/** So far a time is on its way from `from` to `to`, 0 to 1. */
const part = (time: number, from: number, to: number): number => Math.max(0, Math.min(1, (time - from) / (to - from)));
const ease = (at: number): number => at * at * (3 - 2 * at);
/** From 0 past 1 and back to it; `at` in seconds. */
const spring = (at: number, fast = 23, damped = 13): number => (at <= 0 ? 0 : 1 - Math.exp(-damped * at) * Math.cos(fast * at));
/** Goes out: a third of it is left after `ms`. */
const fading = (time: number, ms: number): number => Math.exp(-time / ms);

/** The effects count in 1/80 of a tile's width. */
const UNIT = 80 / TILE.width;

/** A mark that is drawn in the scene's own sizes, and turned with a tile that lies. */
function inScene({ lying }: Place, life: number, draw: (pen: Pen, time: number) => void, more: Partial<Mark> = {}): Mark {
  return {
    ...more,
    age: 0,
    life: life / 1000,
    draw: (pen, _, age) => {
      pen.save();
      if (lying) pen.rotate(FULL / 4);
      pen.scale(UNIT, UNIT);
      draw(pen, age * 1000);
      pen.restore();
    }
  };
}

/** The table draws breath: light runs together from everywhere, and the first cracks glow under the tile. It takes `ms`. */
export const breath = (place: Place, ms: number): Mark => {
  const motes = few(MOTES, place.share);
  return inScene(
    place,
    2 * ms,
    (pen, time) => {
      const drawn = part(time, 0, ms);
      drawCracks(pen, { reach: 90 * drawn ** 1.5, seen: 0.7 * drawn, wide: 0.6 + 0.2 * Math.sin(time / 22) });
      haze(pen, 0, 0, 120, "#aa5aff", 0.5 * drawn ** 2);
      for (const mote of motes) drawMote(pen, mote, part(time, mote.at, mote.at + 300));
    },
    { untilStrike: true }
  );
};

/** All that comes out from under the tile, and goes back into it. */
export function crown(place: Place, form: Form): Mark {
  const shards = few(form.isWhole ? ALL_SHARDS : CROWN_SHARDS, place.share);
  const dust = few(DUST, place.share);
  return inScene(
    place,
    form.ends,
    (pen, time) => {
      const alive = aliveAt(time, form);
      const lit = Math.min(1, time / 70) * alive;
      drawGround(pen, time, form, { alive, lit });
      pen.globalCompositeOperation = "source-over";
      haze(pen, 0, 10, 190, "#03000c", 0.75 * Math.min(1, time / 120) * alive);
      for (const crystal of CROWN_CRYSTALS) drawCrystal(pen, crystal, time, form);
      drawHeart(pen, lit);
      if (form.isWhole) drawGlints(pen, time, form.breaks);
      pen.globalCompositeOperation = "source-over";
      for (const shard of shards) drawShard(pen, shard, part(time, form.breaks + shard.after, form.back + 20));
      if (form.isWhole) drawRingOut(pen, dust, part(time, form.back, form.back + 560));
    },
    { solid: true, stones: (age) => aliveAt(age * 1000, form), endsFrom: form.breaks / 1000 }
  );
}

/** What spreads over the table round the crown: light, waves, and the beds on the cracks. */
function drawGround(pen: Pen, time: number, form: Form, { alive, lit }: { readonly alive: number; readonly lit: number }): void {
  pen.globalCompositeOperation = "lighter";
  if (form.isWhole) drawFromBelow(pen, time, form, alive);
  haze(pen, 0, 0, 300, "#b260ff", (0.42 + 0.5 * fading(time, 150) + 0.06 * Math.sin(time / 120)) * lit * (form.isWhole ? 1 : 0.65));
  drawWaves(pen, time);
  if (form.isWhole) for (const bed of GROWN_BEDS) drawBed(pen, bed, time, form.breaks);
}

/** The light of the stones goes out as the last of them come back. */
const aliveAt = (time: number, { back }: Form): number => 1 - ease(part(time, back - 210, back));

/** On the tile itself: the light of the stones round its edge while it stands on them, and then the gold and a last gleam that runs over it. */
export function edgeOfLight({ lying }: Place, { back, ends, isWhole }: Form): Mark {
  return {
    age: 0,
    life: ends / 1000,
    onTile: true,
    draw: (pen, _, age) => {
      const time = age * 1000;
      const isGold = time > back;
      const seen = isGold ? 1 - part(time, back, back + 560) : 1;
      if (isGold && !isWhole) return;
      pen.globalCompositeOperation = "source-over";
      halo(pen, lying, isGold ? "#ffc860" : "#b45cff", seen * 0.8);
      pen.globalAlpha = seen;
      pen.strokeStyle = isGold ? "#ffdf9a" : "#e0b0ff";
      pen.lineWidth = 3.4;
      pen.stroke();
      if (isWhole) drawGleam(pen, part(time, back + 60, back + 460));
    }
  };
}

function drawGleam(pen: Pen, way: number): void {
  if (way <= 0 || way >= 1) return;
  const at = -160 + 320 * way;
  const light = pen.createLinearGradient(at - 48, -72, at + 48, -36);
  light.addColorStop(0, "#ffecbe00");
  light.addColorStop(0.5, "#ffecbef2");
  light.addColorStop(1, "#ffecbe00");
  pen.clip();
  pen.globalAlpha = 1;
  pen.fillStyle = light;
  pen.fillRect(-160, -160, 320, 320);
}

/** Every one, or every second of them. */
const few = <T>(all: readonly T[], share: number): readonly T[] => all.filter((_, nth) => nth % Math.round(1 / share) === 0);

function drawMote(pen: Pen, { angle, from, color, size }: (typeof MOTES)[number], way: number): void {
  if (way <= 0 || way >= 1) return;
  const [far, turn] = [from * (1 - way ** 1.7), angle + 1.5 * way];
  const [x, y, long] = [far * Math.cos(turn), far * 0.8 * Math.sin(turn), 6 + 26 * way];
  pen.globalAlpha = Math.sin(way * Math.PI);
  pen.strokeStyle = color;
  pen.lineWidth = size;
  pen.beginPath();
  pen.moveTo(x, y);
  pen.lineTo(x + long * Math.cos(turn - 0.25), y + long * 0.8 * Math.sin(turn - 0.25));
  pen.stroke();
}

/** The light under the table: rays that turn, and the cracks it comes through. */
function drawFromBelow(pen: Pen, time: number, { breaks, back }: Form, alive: number): void {
  if (alive <= 0) return;
  for (const ray of RAYS) drawRay(pen, ray, time, Math.min(1, time / 70) * alive);
  const heat = (0.62 + 0.38 * fading(time, 260)) * (0.86 + 0.14 * Math.sin(time / 47));
  drawCracks(pen, { reach: 620 * (1 - (1 - Math.min(1, time / 520)) ** 2) * (1 - ease(part(time, breaks, back))), seen: heat * alive, wide: 0.8 + 0.7 * fading(time, 160) });
}

/** The light the crown grows from. It is under the tile, and seen once that is taken away. */
function drawHeart(pen: Pen, seen: number): void {
  pen.save();
  pen.globalCompositeOperation = "source-over";
  pen.scale(0.62, 1);
  haze(pen, 0, 0, 64, "#e3b4ff", seen);
  pen.restore();
}

const RAY = { long: 256, half: 32 };
const rays = new Map<string, HTMLCanvasElement>();

/** One ray, drawn once in each colour: it grows wider and fades on its way out. */
function rayPicture(color: string): HTMLCanvasElement {
  const known = rays.get(color);
  if (known !== undefined) return known;
  const picture = drawnOnce(RAY.long, 2 * RAY.half, (pen) => {
    const light = pen.createLinearGradient(0.09 * RAY.long, 0, RAY.long, 0);
    light.addColorStop(0, "#c484ff6b");
    light.addColorStop(0.5, `${color}29`);
    light.addColorStop(1, "#3c14c800");
    pen.fillStyle = light;
    pen.beginPath();
    pen.moveTo(0, RAY.half);
    pen.lineTo(RAY.long, 0);
    pen.lineTo(RAY.long, 2 * RAY.half);
    pen.fill();
  });
  rays.set(color, picture);
  return picture;
}

function drawRay(pen: Pen, { turn, speed, half, long, phase, isGold }: (typeof RAYS)[number], time: number, seen: number): void {
  const reach = long + 40 * Math.sin(time / 210 + phase);
  pen.save();
  pen.globalAlpha = seen * (0.55 + 0.45 * Math.sin(time / 170 + phase * 2.1));
  pen.rotate(turn + time * speed);
  pen.scale(reach / RAY.long, (reach * Math.tan(half)) / RAY.half);
  pen.drawImage(rayPicture(isGold ? "#ffc46e" : "#7846ff"), 0, -RAY.half);
  pen.restore();
}

/** How wide each layer of a crack's light is, and how well it is seen. */
const CRACK_LIGHT = [[15, "#7a2cff", 0.26], [6.5, "#c27bff", 0.55], [2.1, "#fff4ff", 1]] as const;

/** `reach`: how far they have run. */
function drawCracks(pen: Pen, { reach, seen, wide }: { readonly reach: number; readonly seen: number; readonly wide: number }): void {
  if (reach <= 0) return;
  pen.lineJoin = pen.lineCap = "round";
  for (const crack of CRACK_WAYS) {
    pen.beginPath();
    for (const way of crack.ways) traceWay(pen, way, reach);
    for (const [width, color, bright] of CRACK_LIGHT) {
      pen.globalAlpha = seen * bright;
      pen.strokeStyle = color;
      pen.lineWidth = width * crack.wide * wide;
      pen.stroke();
    }
  }
}

function traceWay(pen: Pen, way: readonly Step[], reach: number): void {
  const [first, ...rest] = way;
  if (first === undefined || first.far > reach) return;
  pen.moveTo(first.x, first.y);
  let before = first;
  for (const step of rest) {
    const passed = Math.min(1, (reach - before.far) / (step.far - before.far));
    pen.lineTo(before.x + (step.x - before.x) * passed, before.y + (step.y - before.y) * passed);
    if (passed < 1) return;
    before = step;
  }
}

const WAVES = ["#fff0ff", "#be78ff", "#6ea0ff"] as const;

function drawWaves(pen: Pen, time: number): void {
  WAVES.forEach((color, nth) => {
    const way = part(time, nth * 55, 520 + nth * 145);
    if (way <= 0 || way >= 1) return;
    const out = 1 - (1 - way) ** 2.3;
    pen.globalAlpha = 0.8 * (1 - way) ** 1.5;
    drawRing(pen, color, (13 - 3 * nth) * (1 - way) + 1, { x: 34 + (420 + 60 * nth) * out, y: 56 + (400 + 60 * nth) * out });
  });
}

function drawRing(pen: Pen, color: string, width: number, reach: Spot): void {
  pen.strokeStyle = color;
  pen.lineWidth = width;
  pen.beginPath();
  pen.ellipse(0, 0, reach.x, reach.y, 0, 0, FULL);
  pen.stroke();
}

/** Draws a stone, and once more over itself as a light: that much it glows. */
function drawStone(pen: Pen, [x, y, width, height]: Cut, at: Spot, glows: number): void {
  if (stones === null) return;
  pen.globalCompositeOperation = "source-over";
  pen.globalAlpha = 1;
  pen.drawImage(stones.sheet, x, y, width, height, at.x, at.y, width, height);
  if (glows <= 0.04) return;
  pen.globalCompositeOperation = "lighter";
  pen.globalAlpha = Math.min(1, glows);
  pen.drawImage(stones.sheet, x, y, width, height, at.x, at.y, width, height);
}

function drawBed(pen: Pen, { x, y, far, stone, color, turn, size, late }: GrownBed, time: number, breaks: number): void {
  const gone = breaks + bedBreaks(far);
  const grown = spring((time - late) / 1000, 20, 11) * (1 - ease(part(time, gone - 90, gone + 10)));
  if (grown <= 0.02) return;
  const [fresh, wide] = [fading(time - late, 130), size * Math.min(1, grown)];
  pen.globalCompositeOperation = "lighter";
  haze(pen, x, y, 74 * wide + 30 * fresh, color, 0.34 + 0.6 * fresh);
  pen.globalCompositeOperation = "source-over";
  haze(pen, x, y + 5, 46 * wide, "#03000a", 0.55);
  pen.save();
  pen.translate(x, y);
  pen.rotate(turn);
  pen.scale(grown * size * STONE * 1.12, grown * size * STONE * 1.12);
  const [cutX, cutY, width, height, middleX, middleY] = stone;
  drawStone(pen, [cutX, cutY, width, height], { x: -middleX, y: -middleY }, Math.min(0.9, Math.max(0, Math.sin(time / 150 - far / 60)) * 0.45 + fresh));
  pen.restore();
}

function drawCrystal(pen: Pen, crystal: Crystal, time: number, { breaks, back }: Form): void {
  const { cut, corner, foot, angle, late, chance } = crystal;
  const grown = spring((time - late) / 1000) * (1 - ease(part(time, breaks + 60 + 110 * chance, back - 30)));
  if (grown <= 0.015) return;
  pen.save();
  pen.translate(foot.x, foot.y);
  // It grows along itself.
  pen.rotate(angle);
  pen.scale(grown * STONE, Math.min(1.12, 0.4 + 0.6 * grown) * STONE);
  pen.rotate(-angle);
  drawStone(pen, cut, corner, glowOf(crystal, time) + part(time, breaks, back) * 0.7);
  pen.restore();
}

/** It is bright as it comes, breathes with its ring, and once a light goes over the whole crown. */
function glowOf({ ring, tip, angle, late }: Crystal, time: number): number {
  const along = tip.x + tip.y * 0.5 + 420 - 1.05 * (time - 330);
  return fading(time - late, 120) * 0.9 + Math.max(0, Math.sin(time / 165 - ring * 0.9 + angle)) * 0.22 + Math.exp(-(along * along) / 5200) * 0.95;
}

function drawGlints(pen: Pen, time: number, breaks: number): void {
  if (time > breaks + 60) return;
  pen.globalCompositeOperation = "lighter";
  for (const { x, y, at, size } of GLINTS) {
    const seen = Math.sin(part(time, at, at + 330) * Math.PI);
    if (seen > 0.001) drawStar(pen, x, y, size * seen, seen);
  }
}

function drawStar(pen: Pen, x: number, y: number, size: number, seen: number): void {
  pen.globalAlpha = seen;
  pen.fillStyle = "#ffffff";
  for (const [long, high] of [[size, 0], [0, size]] as const) {
    pen.beginPath();
    pen.moveTo(x - long, y - high);
    pen.quadraticCurveTo(x + high * 0.05, y + long * 0.05, x + long, y + high);
    pen.quadraticCurveTo(x - high * 0.05, y - long * 0.05, x - long, y - high);
    pen.fill();
  }
  haze(pen, x, y, size * 0.7, "#e6c8ff", seen * 0.6);
}

/** Thrown out a little, and then back into the tile. */
function drawShard(pen: Pen, { x, y, nth, turn, spin, size, out, bend }: Shard, way: number): void {
  if (stones === null || way <= 0 || way >= 1) return;
  const far = (Math.hypot(x, y) + out * Math.sin(Math.min(1, way * 2.6) * (Math.PI / 2))) * (1 - way ** 2.4);
  const angle = Math.atan2(y, x) + bend * way ** 2;
  const drawn = size * STONE * 1.3 * (1 - 0.55 * way ** 3) * SPLINTER;
  pen.save();
  pen.globalAlpha = Math.min(1, way * 9);
  pen.translate(far * Math.cos(angle), far * Math.sin(angle));
  pen.rotate(turn + spin * way);
  pen.drawImage(stones.splinters, nth * SPLINTER, 0, SPLINTER, SPLINTER, -drawn / 2, -drawn / 2, drawn, drawn);
  pen.restore();
}

/** The tile has taken all of it in: a ring of gold and dust. */
function drawRingOut(pen: Pen, dust: typeof DUST, way: number): void {
  if (way <= 0 || way >= 1) return;
  const out = 1 - (1 - way) ** 2.6;
  pen.globalCompositeOperation = "lighter";
  pen.globalAlpha = 0.9 * (1 - way) ** 1.5;
  drawRing(pen, "#ffd682", 8 * (1 - way) + 1, { x: 30 + 240 * out, y: 52 + 240 * out });
  pen.globalAlpha = (1 - way) ** 1.3;
  for (const { angle, speed, size, color } of dust) {
    const gone = (speed * (1 - Math.exp(-4 * way))) / 2.6;
    pen.fillStyle = color;
    pen.beginPath();
    pen.arc((28 + gone) * Math.cos(angle), (50 + gone) * Math.sin(angle), size * (1 - 0.4 * way), 0, FULL);
    pen.fill();
  }
}
