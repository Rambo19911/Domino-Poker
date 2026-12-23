import { COIN_BACK_PICTURE, COIN_PICTURE } from "../store/shopArt";
import type { Particle, Pen } from "./particles";

/** A gold coin that turns in the air. Its turn is drawn once, into 32 pictures: the rim shows as it turns, and the light passes over the face. */

const FULL = Math.PI * 2;
const PICTURES = 32;
const IN_A_ROW = 8;
/** One picture's side, in pixels. */
const SIDE = 144;
const RADIUS = SIDE * 0.46;
const THICK = SIDE * 0.08;
/** Of a coin's `size`: the side of its picture. */
const SIZE = 2.17;
/** A coin that lies on the ground is seen from the side: this much of its height is left. */
const LYING = 0.42;
const FALLS_OVER_S = 0.22;

let pictures: HTMLCanvasElement | null = null;
let loading: Promise<void> | undefined;

/** Asked for before the coins are: until their pictures have come there is nothing to see of them. */
export function loadCoins(): Promise<void> {
  return (loading ??= Promise.all([load(COIN_PICTURE), load(COIN_BACK_PICTURE)]).then(
    ([front, back]) => void (pictures = turning(front, back)),
    // Another match may have better luck.
    () => void (loading = undefined)
  ));
}

async function load(src: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

function turning(front: HTMLImageElement, back: HTMLImageElement): HTMLCanvasElement | null {
  const canvas = document.createElement("canvas");
  canvas.width = SIDE * IN_A_ROW;
  canvas.height = SIDE * (PICTURES / IN_A_ROW);
  const pen = canvas.getContext("2d");
  if (pen === null) return null;
  for (let nth = 0; nth < PICTURES; nth++) {
    pen.save();
    pen.translate((nth % IN_A_ROW) * SIDE + SIDE / 2, Math.floor(nth / IN_A_ROW) * SIDE + SIDE / 2);
    drawTurned(pen, (nth / PICTURES) * FULL, front, back);
    pen.restore();
  }
  return canvas;
}

function drawTurned(pen: Pen, angle: number, front: HTMLImageElement, back: HTMLImageElement): void {
  const facing = Math.cos(angle);
  const wide = Math.max(0.035, Math.abs(facing));
  const rim = THICK * Math.sin(angle) * (facing > 0 ? 1 : -1);
  drawRim(pen, wide, rim);
  pen.translate(rim / 2, 0);
  pen.scale(wide, 1);
  pen.drawImage(facing >= 0 ? front : back, -RADIUS, -RADIUS, RADIUS * 2, RADIUS * 2);
  pen.beginPath();
  pen.arc(0, 0, RADIUS, 0, FULL);
  pen.clip();
  pen.fillStyle = `rgb(40 20 0 / ${(1 - Math.abs(facing)) * 0.5})`;
  pen.fillRect(-RADIUS, -RADIUS, SIDE, SIDE);
  const shine = -RADIUS + Math.sin(angle) * RADIUS * 2.4;
  const light = pen.createLinearGradient(shine - 38, -RADIUS, shine + 64, RADIUS);
  light.addColorStop(0, "#fff0");
  light.addColorStop(0.5, "#ffeab055");
  light.addColorStop(1, "#fff0");
  pen.globalCompositeOperation = "lighter";
  pen.fillStyle = light;
  pen.fillRect(-RADIUS, -RADIUS, SIDE, SIDE);
}

function drawRim(pen: Pen, wide: number, rim: number): void {
  const gold = pen.createLinearGradient(0, -RADIUS, 0, RADIUS);
  gold.addColorStop(0, "#fbe6a0");
  gold.addColorStop(0.35, "#a87722");
  gold.addColorStop(0.6, "#e7bd58");
  gold.addColorStop(1, "#5d3d0c");
  pen.fillStyle = gold;
  const side = Math.sign(rim);
  const layers = Math.ceil(Math.abs(rim));
  for (let layer = 0; layer <= layers; layer++) {
    pen.beginPath();
    pen.ellipse(-side * layer + rim / 2, 0, RADIUS * wide, RADIUS, 0, 0, FULL);
    pen.fill();
  }
  if (layers <= 2) return;
  // The fine cuts across the rim.
  pen.strokeStyle = "#6b471266";
  pen.lineWidth = 1.2;
  for (let y = -RADIUS + 5; y < RADIUS; y += 5) {
    const edge = Math.sqrt(RADIUS * RADIUS - y * y) * wide * -side;
    pen.beginPath();
    pen.moveTo(edge + rim / 2, y);
    pen.lineTo(edge - rim / 2, y);
    pen.stroke();
  }
}

export function drawCoin(pen: Pen, { x, y, size, turn = 0, lean = 0, lain = 0, age, life }: Particle): void {
  if (pictures === null) return;
  const nth = ((Math.round((turn / FULL) * PICTURES) % PICTURES) + PICTURES) % PICTURES;
  const over = Math.min(1, lain / FALLS_OVER_S);
  const side = size * SIZE;
  pen.save();
  pen.translate(x, y);
  pen.scale(1, 1 - (1 - LYING) * over);
  pen.rotate(lean * (1 - over));
  pen.globalAlpha = Math.min(1, (1 - age / life) * 5);
  pen.drawImage(pictures, (nth % IN_A_ROW) * SIDE, Math.floor(nth / IN_A_ROW) * SIDE, SIDE, SIDE, -side / 2, -side / 2, side, side);
  pen.restore();
}
