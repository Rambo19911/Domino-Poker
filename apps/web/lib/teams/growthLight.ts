import { ScenePlayer } from "../effects/scenePlayer";
import { chance, ease, easeOut, part } from "../parcels/curves";
import { drawSpark, drawSpot, warmLights } from "../parcels/lights";
import type { Pen } from "../slam/particles";
import type { SceneSize } from "./newLevel";

/**
 * The light in the hall as the crystal grows, by its time alone, in seconds: what is seen at a moment depends on nothing before
 * it, so it is always where the film and the sound are. The blows are those of the sounds (`crystal_level_*.mp3`).
 */

export interface LightStage {
  readonly width: number;
  readonly height: number;
  /** The heart of the crystal. */
  readonly x: number;
  readonly y: number;
  /** The width of the crystal's picture: all else is measured by it. */
  readonly unit: number;
  /** Where the pedestal stands. */
  readonly floor: number;
}

/** The two pictures it is drawn on: what lies behind the crystal, and what is before it. */
export interface LightPens {
  readonly under: Pen;
  readonly over: Pen;
}

// ---- its colours ----

interface Stone {
  readonly main: string;
  readonly light: string;
  readonly deep: string;
}
/** Each age of the crystal is another stone. */
const EMERALD: Stone = { main: "#35f5a2", light: "#c9ffe9", deep: "#0a7a50" };
const SAPPHIRE: Stone = { main: "#4d8dff", light: "#d3e4ff", deep: "#1a3bb4" };
const AMETHYST: Stone = { main: "#c56bff", light: "#f4dbff", deep: "#6b1cc0" };
const GOLD = "#ffd27a";

const stoneAt = (level: number): Stone => (level <= 10 ? EMERALD : level <= 20 ? SAPPHIRE : AMETHYST);

// ---- its pictures, each drawn once ----

const pictures = new Map<string, HTMLCanvasElement>();
function pictureOf(name: string, width: number, height: number, paint: (pen: Pen) => void): HTMLCanvasElement {
  const known = pictures.get(name);
  if (known !== undefined) return known;
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const pen = canvas.getContext("2d");
  if (pen !== null) paint(pen);
  pictures.set(name, canvas);
  return canvas;
}

const STAR = 768;
/** Rays that go out from the middle to all sides. `nth`: two that turn against each other are not the same. */
const starOf = (color: string, nth: number): HTMLCanvasElement =>
  pictureOf(`star ${color} ${nth}`, STAR, STAR, (pen) => {
    const middle = STAR / 2;
    pen.filter = "blur(5px)";
    const light = pen.createRadialGradient(middle, middle, 0, middle, middle, middle);
    light.addColorStop(0, `${color}ff`);
    light.addColorStop(0.3, `${color}8c`);
    light.addColorStop(0.7, `${color}2e`);
    light.addColorStop(1, `${color}00`);
    pen.fillStyle = light;
    for (let ray = 0; ray < 26; ray++) {
      const angle = ((ray + chance(ray * 7 + nth) * 0.9) / 26) * 2 * Math.PI;
      const half = 0.012 + 0.05 * chance(ray * 3 + nth * 11) ** 2;
      const far = middle * (0.55 + 0.45 * chance(ray * 5 + nth * 3));
      pen.beginPath();
      pen.moveTo(middle, middle);
      for (const side of [angle - half, angle + half]) pen.lineTo(middle + far * Math.cos(side), middle + far * Math.sin(side));
      pen.fill();
    }
  });

const RING = 512;
const ringOf = (color: string): HTMLCanvasElement =>
  pictureOf(`ring ${color}`, RING, RING, (pen) => {
    const middle = RING / 2;
    const light = pen.createRadialGradient(middle, middle, middle * 0.62, middle, middle, middle);
    light.addColorStop(0, `${color}00`);
    light.addColorStop(0.62, `${color}4d`);
    light.addColorStop(0.86, `${color}e6`);
    light.addColorStop(0.92, "#ffffff");
    light.addColorStop(0.96, `${color}66`);
    light.addColorStop(1, `${color}00`);
    pen.fillStyle = light;
    pen.fillRect(0, 0, RING, RING);
  });

const [SHARD_WIDE, SHARD_HIGH, SHAPES] = [144, 352, 4];
/** A splinter of the stone, with a point at each end and three faces towards the eye. */
const shardOf = (stone: Stone, shape: number): HTMLCanvasElement =>
  pictureOf(`shard ${stone.main} ${shape}`, SHARD_WIDE, SHARD_HIGH, (pen) => {
    const at = (x: number, y: number): readonly [number, number] => [6 + x * (SHARD_WIDE - 12), 6 + y * (SHARD_HIGH - 12)];
    const [one, other] = [0.18 + 0.2 * chance(shape * 3 + 1), 0.62 + 0.24 * chance(shape * 3 + 2)];
    const [top, bottom] = [at(0.4 + 0.25 * chance(shape), 0), at(0.35 + 0.3 * chance(shape + 9), 1)];
    const [left, right] = [[at(0, one), at(0.06, other)], [at(1, one + 0.1), at(0.9, other + 0.06)]] as const;
    const [upper, lower] = [at(0.42, one + 0.05), at(0.36, other + 0.02)];
    const face = (corners: readonly (readonly [number, number])[], from: string, to: string): void => {
      const light = pen.createLinearGradient(0, 0, SHARD_WIDE * 0.7, SHARD_HIGH);
      light.addColorStop(0, from);
      light.addColorStop(1, to);
      pen.fillStyle = light;
      pen.beginPath();
      for (const [x, y] of corners) pen.lineTo(x, y);
      pen.closePath();
      pen.fill();
      pen.stroke();
    };
    pen.strokeStyle = `${stone.light}b0`;
    pen.lineWidth = 2;
    pen.lineJoin = "round";
    pen.globalAlpha = 0.94;
    face([top, left[0], upper], stone.light, stone.main);
    face([left[0], left[1], lower, upper], stone.main, stone.deep);
    face([left[1], bottom, lower], stone.deep, stone.main);
    face([top, upper, right[0]], stone.main, stone.light);
    face([upper, lower, right[1], right[0]], stone.light, stone.main);
    face([lower, bottom, right[1]], stone.main, stone.deep);
  });

// ---- its moments ----

/** A blow: the light breaks out of the crystal. */
interface Blow {
  readonly at: number;
  /** 1: as strong as there is one. */
  readonly strong: number;
  /** So many sparks. */
  readonly sparks: number;
  /** How far its rays go, by the unit; 0: it has none. */
  readonly rays: number;
  /** So long they are seen. */
  readonly calm: number;
}

interface Moments {
  readonly lasts: number;
  readonly blows: readonly Blow[];
  /** Light gathers in the crystal until then. */
  readonly gathers: number;
  /** From the first of the two to the second the stone hangs in pieces all over the screen. */
  readonly broken: readonly [from: number, to: number] | null;
  /** Light runs up the walls of the hall. */
  readonly answers: number | null;
  /** It goes over the whole hall, and glitter falls: so much of it. */
  readonly over: number;
  readonly glitter: number;
  /** How dark all else is until then. */
  readonly dark: number;
}

export const LIGHTS: Readonly<Record<SceneSize, Moments>> = {
  small: {
    lasts: 3.4,
    blows: [{ at: 0, strong: 0.32, sparks: 16, rays: 0, calm: 0.3 }, { at: 1.15, strong: 0.62, sparks: 40, rays: 1.5, calm: 0.75 }],
    gathers: 0,
    broken: null,
    answers: null,
    over: 1.2,
    glitter: 26,
    dark: 0
  },
  middle: {
    lasts: 4.4,
    blows: [{ at: 0, strong: 0.36, sparks: 20, rays: 0, calm: 0.3 }, { at: 1.35, strong: 0.78, sparks: 64, rays: 2.1, calm: 0.95 }],
    gathers: 1.2,
    broken: null,
    answers: 2.1,
    over: 2.45,
    glitter: 54,
    dark: 0.25
  },
  great: {
    lasts: 5.6,
    blows: [{ at: 0.85, strong: 0.9, sparks: 90, rays: 2.6, calm: 0.6 }, { at: 2.3, strong: 1, sparks: 150, rays: 4.2, calm: 1.5 }],
    gathers: 0.85,
    broken: [0.85, 2.3],
    answers: null,
    over: 2.8,
    glitter: 130,
    dark: 0.62
  }
};

/** Nothing before the moment, all of it at the moment, and then less and less. */
const since = (time: number, moment: number, calm: number): number => (time < moment ? 0 : Math.exp((moment - time) / calm));

/** The hall is dark while the crystal is about to break, and lights up again with it. */
const darkAt = (time: number, { dark, over, blows }: Moments): number => dark * ease(part(time, 0, 0.6)) * (1 - ease(part(time, blows.at(-1)!.at, over + 0.3)));

/** How far the picture is shaken by the time, in parts of the unit. */
export function shakeAt(time: number, size: SceneSize): readonly [across: number, down: number] {
  const by = LIGHTS[size].blows.reduce((sum, { at, strong }) => sum + (strong > 0.7 ? 0.018 * strong * since(time, at, 0.11) : 0), 0);
  return [by * Math.sin(time * 113), by * Math.cos(time * 91)];
}

// ---- how it is drawn ----

function drawPicture(pen: Pen, picture: HTMLCanvasElement, x: number, y: number, wide: number, high: number, turn: number, seen: number): void {
  if (seen <= 0.004) return;
  pen.save();
  pen.translate(x, y);
  pen.rotate(turn);
  pen.globalAlpha = Math.min(1, seen);
  pen.drawImage(picture, -wide, -high, 2 * wide, 2 * high);
  pen.restore();
}

/** Behind the crystal: the dark, the rays, and the light on the walls and the floor. */
function drawUnder(pen: Pen, stage: LightStage, moments: Moments, stones: (time: number) => Stone, time: number): void {
  const { width, height, x, y, unit, floor } = stage;
  pen.clearRect(0, 0, width, height);
  pen.globalCompositeOperation = "source-over";
  const dark = darkAt(time, moments);
  if (dark > 0.004) {
    pen.globalAlpha = dark;
    pen.fillStyle = "#000000";
    pen.fillRect(0, 0, width, height);
  }
  pen.globalCompositeOperation = "lighter";
  if (time < moments.gathers) drawSpot(pen, x, y, unit * 0.7, unit * 0.7, stones(0).main, 0.7 * part(time, 0, moments.gathers) ** 2);
  for (const { at, strong, rays, calm } of moments.blows) {
    if (time < at) continue;
    const [{ main, light }, seen, open] = [stones(at), since(time, at, calm), easeOut(part(time, at, at + 0.5))];
    if (rays > 0) {
      const far = unit * rays * (0.35 + 0.65 * open);
      drawPicture(pen, starOf(main, 1), x, y, far, far, time * 0.16, 0.95 * strong * seen);
      drawPicture(pen, starOf(light, 2), x, y, far * 0.8, far * 0.8, 1 - time * 0.21, 0.6 * strong * seen);
    }
    drawSpot(pen, x, y, unit * (0.7 + rays * 0.35), unit * (0.6 + rays * 0.28), main, 0.9 * strong * seen);
    // Over the floor.
    const wave = part(time, at, at + 0.9);
    drawPicture(pen, ringOf(main), x, floor, unit * 1.9 * easeOut(wave) * (0.6 + 0.5 * strong), unit * 0.42 * easeOut(wave) * (0.6 + 0.5 * strong), 0, strong * (1 - wave) ** 1.4);
  }
  const over = part(time, moments.over, moments.over + 1.6);
  if (over > 0) drawSpot(pen, x, y, width * (0.25 + 0.45 * easeOut(over)), height * (0.35 + 0.45 * easeOut(over)), stones(time).main, 0.62 * Math.max(0.35, moments.blows.at(-1)!.strong) * Math.sin(Math.PI * Math.sqrt(over)));
  if (moments.answers !== null) drawAnswer(pen, stage, stones(time), time - moments.answers);
}

const TRAIL = 14;
/** Two lights run up the sides of the hall, and meet over the crystal. */
function drawAnswer(pen: Pen, { x, y, unit, floor }: LightStage, { main, light }: Stone, time: number): void {
  if (time < 0) return;
  const [head, fades] = [easeOut(part(time, 0, 0.5)), since(time, 0.45, 0.45)];
  const high = floor - y + unit * 0.55;
  for (let nth = 0; nth < TRAIL; nth++) {
    const way = Math.max(0, head - nth * 0.045) * (Math.PI / 2);
    const seen = (1 - nth / TRAIL) * (time < 0.45 ? 1 : fades);
    for (const side of [-1, 1]) {
      const [across, up] = [x + side * unit * 0.57 * Math.cos(way), floor - high * Math.sin(way)];
      drawSpot(pen, across, up, unit * 0.2, unit * 0.26, main, 0.75 * seen);
      if (nth < 3) drawSpot(pen, across, up, unit * 0.07, unit * 0.09, light, seen);
    }
  }
  const met = since(time, 0.45, 0.4);
  drawPicture(pen, starOf(light, 1), x, floor - high, unit * 0.7, unit * 0.7, time * 0.4, 0.8 * met);
  drawSpot(pen, x, floor - high * 0.7, unit * 0.9, unit * 0.8, main, 0.9 * met);
}

/** Before it: the pieces of the stone, the sparks, the glitter and the flash. */
function drawOver(pen: Pen, stage: LightStage, moments: Moments, stones: (time: number) => Stone, time: number): void {
  const { width, height, x, y, unit } = stage;
  pen.clearRect(0, 0, width, height);
  pen.globalCompositeOperation = "source-over";
  if (moments.broken !== null) drawShards(pen, stage, stones(moments.broken[0]), stones(moments.broken[1]), moments.broken, time);
  pen.globalCompositeOperation = "lighter";
  if (time < moments.gathers) drawGathering(pen, stage, stones(0), moments.gathers, time);
  for (const [nth, blow] of moments.blows.entries()) {
    if (time < blow.at) continue;
    const { at, strong } = blow;
    const { main, light } = stones(at);
    const flash = since(time, at, 0.075 + 0.05 * strong);
    drawSpot(pen, x, y, unit * (0.5 + 0.7 * strong), unit * (0.5 + 0.7 * strong), light, 0.8 * strong * flash);
    drawSpot(pen, x, y, unit * 0.5 * strong, unit * 0.5 * strong, "#ffffff", 0.75 * strong * flash);
    const wave = part(time, at, at + 0.75);
    if (strong > 0.7) drawPicture(pen, ringOf(main), x, y, unit * (0.2 + 2.6 * easeOut(wave) * strong), unit * (0.2 + 2.6 * easeOut(wave) * strong), 0, 0.75 * strong * (1 - wave) ** 1.6);
    drawSparks(pen, stage, blow, nth, [main, light, GOLD], time - at);
  }
  drawGlitter(pen, stage, moments, stones(time), time - moments.over);
}

const GATHERED = 90;
/** Specks come from all sides, round and round, and go into the crystal. */
function drawGathering(pen: Pen, { x, y, unit, width }: LightStage, { main, light }: Stone, until: number, time: number): void {
  for (let nth = 0; nth < GATHERED; nth++) {
    const starts = chance(nth * 5) * until * 0.62;
    const way = part(time, starts, starts + until * 0.38);
    if (way <= 0 || way >= 1) continue;
    const away = (0.18 + 0.4 * chance(nth * 3 + 1)) * width * (1 - way * way);
    const turn = chance(nth * 7 + 2) * 2 * Math.PI + way * 1.5;
    const side = unit * (0.012 + 0.02 * chance(nth * 11)) * (1.3 - 0.6 * way);
    drawSpot(pen, x + Math.cos(turn) * away, y + Math.sin(turn) * away * 0.72, side * 2, side * 2, nth % 3 === 0 ? light : main, Math.sin(Math.PI * Math.sqrt(way)));
  }
}

const SHARDS = 64;
/** The stone breaks, its pieces fly out over all of the screen, hang there for a moment, and come together to the new one. */
function drawShards(pen: Pen, { x, y, unit, width, height }: LightStage, before: Stone, after: Stone, [from, to]: readonly [number, number], time: number): void {
  if (time < from || time >= to) return;
  const middle = (from + to) / 2;
  const seen = Math.min(part(time, from, from + 0.06), 1 - part(time, to - 0.08, to));
  for (let nth = 0; nth < SHARDS; nth++) {
    const late = 0.1 * chance(nth * 13);
    const [out, back] = [easeOut(part(time, from, middle + 0.12)), part(time, middle + 0.05 + late, to - 0.03) ** 2.6];
    const angle = ((nth + 0.7 * chance(nth)) / SHARDS) * 2 * Math.PI * 5;
    const reach = 0.12 + 0.88 * Math.sqrt(chance(nth * 5 + 3));
    const far = reach * out * (1 - back);
    const near = 0.35 + 1.15 * chance(nth * 17 + 5) ** 3;
    const large = (unit / SHARD_HIGH) * 0.34 * near * (0.35 + 0.65 * out) * (1 - 0.5 * back);
    const spun = (chance(nth * 19) - 0.5) * 9 * (out * 0.8 + (time - from) * 0.35);
    // As it turns round its length, its width is seen to change.
    const wide = 0.35 + 0.65 * Math.abs(Math.cos(spun * 1.3 + nth));
    // One that has another colour in the new stone takes it on its way back.
    const picture = shardOf(back > 0.02 ? after : before, nth % SHAPES);
    drawPicture(pen, picture, x + Math.cos(angle) * far * width * 0.56, y + Math.sin(angle) * far * height * 0.62, (SHARD_WIDE / 2) * large * wide, (SHARD_HIGH / 2) * large, angle + spun, seen);
  }
}

/** Streaks that are thrown out and fall. */
function drawSparks(pen: Pen, { x, y, unit }: LightStage, { sparks, strong }: Blow, salt: number, colors: readonly [string, string, string], time: number): void {
  const lasts = 0.7 + 0.8 * strong;
  if (time > lasts) return;
  pen.lineCap = "round";
  for (let nth = 0; nth < sparks; nth++) {
    const life = lasts * (0.45 + 0.55 * chance(nth * 3 + salt));
    if (time > life) continue;
    const angle = chance(nth * 7 + salt * 31) * 2 * Math.PI;
    const speed = unit * (1.2 + 5.4 * chance(nth * 11 + salt) ** 1.5) * (0.45 + 0.55 * strong);
    const at = (when: number): readonly [number, number] => {
      const way = (1 - Math.exp(-3.2 * when)) / 3.2;
      return [x + Math.cos(angle) * speed * way, y + Math.sin(angle) * speed * way * 0.85 + unit * 0.95 * when * when];
    };
    const [[toX, toY], [fromX, fromY]] = [at(time), at(Math.max(0, time - 0.035))];
    pen.globalAlpha = (1 - time / life) ** 0.7;
    pen.strokeStyle = colors[nth % 5 === 0 ? 2 : nth % 2]!;
    pen.lineWidth = unit * (0.005 + 0.006 * chance(nth * 13));
    pen.beginPath();
    pen.moveTo(fromX, fromY);
    pen.lineTo(toX, toY);
    pen.stroke();
  }
}

/** It twinkles as it sinks, and is gone when the words are read. */
function drawGlitter(pen: Pen, { x, width, height, unit }: LightStage, { glitter, lasts, over, blows }: Moments, { main, light }: Stone, time: number): void {
  if (time <= 0) return;
  const wide = blows.at(-1)!.strong === 1 ? width : unit * 1.7;
  for (let nth = 0; nth < glitter; nth++) {
    const starts = 0.5 * chance(nth * 3);
    const life = (lasts - over - starts) * (0.6 + 0.4 * chance(nth * 5));
    const way = (time - starts) / life;
    if (way <= 0 || way >= 1) continue;
    const across = x + (chance(nth * 7) - 0.5) * wide + Math.sin(time * 1.4 + nth) * unit * 0.03;
    const down = height * (0.04 + 0.72 * chance(nth * 11)) + unit * (0.12 + 0.22 * chance(nth * 13)) * time;
    const twinkles = 0.45 + 0.55 * Math.sin(time * (5 + 6 * chance(nth * 17)) + nth * 2) ** 2;
    const side = unit * (0.008 + 0.014 * chance(nth * 19));
    const seen = Math.sin(Math.PI * way) * twinkles;
    drawSpot(pen, across, down, side * 2.2, side * 2.2, nth % 3 === 0 ? light : nth % 3 === 1 ? main : GOLD, seen);
    if (nth % 4 === 0) drawSpark(pen, across, down, side * 2.6, seen);
  }
}

/** Has all of its pictures at hand. */
function warm(stone: Stone): void {
  const { main, light } = stone;
  warmLights(main, [light, GOLD]);
  starOf(main, 1);
  starOf(light, 2);
  ringOf(main);
  for (let shape = 0; shape < SHAPES; shape++) shardOf(stone, shape);
}

/**
 * Plays it once. `from`: the level that stood there; where another age begins the stone is another one from the last blow on.
 * Answers how to end it; whatever ends it, both pictures are empty then.
 */
export function playLight(pens: LightPens, stage: LightStage, { from, level, size }: { readonly from: number; readonly level: number; readonly size: SceneSize }): () => void {
  const moments = LIGHTS[size];
  const [before, after] = [stoneAt(Math.max(from, 1)), stoneAt(level)];
  const stands = moments.blows.at(-1)!.at;
  const stones = (time: number): Stone => (time < stands ? before : after);
  // Made only when the stone breaks, they would cost that picture.
  for (const stone of [before, after]) warm(stone);
  const player = new ScenePlayer(
    (time) => {
      drawUnder(pens.under, stage, moments, stones, time);
      drawOver(pens.over, stage, moments, stones, time);
    },
    moments.lasts,
    () => {
      // Their memory is free again.
      for (const { canvas } of [pens.under, pens.over]) canvas.width = canvas.height = 0;
    }
  );
  player.play();
  return player.end;
}
