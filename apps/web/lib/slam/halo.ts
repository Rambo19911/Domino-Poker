import { FULL, type Pen } from "./particles";

/** A tile that stands, in an effect's units, and how far a halo reaches out from it. */
const TILE = { width: 80, height: 144, corner: 11 };
const REACH = 44;
const [WIDTH, HEIGHT] = [TILE.width + 2 * REACH, TILE.height + 2 * REACH];
/** So much finer than the units its picture is. */
const FINE = 2;

const halos = new Map<string, HTMLCanvasElement>();

/** A soft light or shadow round a tile, and nothing of it on the tile. The pen stands in the tile's middle. Its picture is drawn once for each colour. */
export function halo(pen: Pen, lying: boolean, color: string, seen: number): void {
  if (seen <= 0) return;
  let picture = halos.get(color);
  if (picture === undefined) halos.set(color, (picture = haloPicture(color)));
  pen.save();
  if (lying) pen.rotate(FULL / 4);
  pen.globalAlpha = Math.min(1, seen);
  pen.drawImage(picture, -WIDTH / 2, -HEIGHT / 2, WIDTH, HEIGHT);
  pen.restore();
}

function haloPicture(color: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * FINE;
  canvas.height = HEIGHT * FINE;
  const pen = canvas.getContext("2d");
  if (pen === null) return canvas;
  pen.fillStyle = pen.shadowColor = color;
  pen.shadowBlur = REACH * FINE * 0.8;
  pen.scale(FINE, FINE);
  const trace = (): void => {
    pen.beginPath();
    pen.roundRect(REACH, REACH, TILE.width, TILE.height, TILE.corner);
    pen.fill();
  };
  trace();
  pen.shadowColor = "transparent";
  pen.globalCompositeOperation = "destination-out";
  trace();
  return canvas;
}
