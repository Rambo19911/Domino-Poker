import { LAUREL_LEAF_PICTURES, LAUREL_PICTURE } from "../../store/shopArt";
import { loadPicture } from "../../slam/picture";
import type { Pen } from "../../slam/particles";

/** The pictures the laurel is drawn with, and how a leaf and the whole wreath are laid on a canvas. */

export const LEAF_KINDS = LAUREL_LEAF_PICTURES.length;
/** The wreath's picture and the room round it for its shadow, in the picture's pixels. */
const SIDE = 840;
const ROOM = 100;
const SHADOW = { color: "#0009", blur: 54, down: 24 };
/** The side of the small picture in which the light passes over the leaves. */
const SHINE = 420;
/** The light lies aslant. How far it goes in one pass, and where it begins: outside of the wreath on both sides. */
const PASS = { from: -200, way: 1_040, wide: 100 };

interface Art {
  readonly leaves: readonly HTMLImageElement[];
  readonly wreath: HTMLImageElement;
  /** The wreath with its shadow: a blur is too slow to be made anew for each picture. */
  readonly shaded: HTMLCanvasElement;
  readonly shine: HTMLCanvasElement;
}

let art: Art | null = null;
let loading: Promise<void> | undefined;

/** Asked for as a final's table is opened: until the pictures have come there is nothing to see of the laurel. */
export function loadLaurel(): Promise<void> {
  return (loading ??= Promise.all([loadPicture(LAUREL_PICTURE), ...LAUREL_LEAF_PICTURES.map(loadPicture)]).then(
    ([wreath, ...leaves]) => void (art = { leaves, wreath, shaded: withShadow(wreath), shine: square(SHINE) }),
    // Another final may have better luck.
    () => void (loading = undefined)
  ));
}

function square(side: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = side;
  return canvas;
}

function withShadow(wreath: HTMLImageElement): HTMLCanvasElement {
  const canvas = square(SIDE + 2 * ROOM);
  const pen = canvas.getContext("2d");
  if (pen === null) return canvas;
  pen.shadowColor = SHADOW.color;
  pen.shadowBlur = SHADOW.blur;
  pen.shadowOffsetY = SHADOW.down;
  pen.drawImage(wreath, ROOM, ROOM, SIDE, SIDE);
  return canvas;
}

/** A leaf about the pen's middle, `long` from end to end; `kind`: which of them. */
export function drawLeaf(pen: Pen, kind: number, long: number): void {
  const leaf = art?.leaves[kind];
  if (leaf === undefined) return;
  const thick = (long * leaf.height) / leaf.width;
  pen.drawImage(leaf, -long / 2, -thick / 2, long, thick);
}

/** The wreath in a square with this corner and side. `pass`: how far the light has gone over it, 0 to 1; it adds up on what is there. */
export function drawWreath(pen: Pen, x: number, y: number, side: number, pass: number): void {
  if (art === null) return;
  const seen = pen.globalAlpha;
  const room = (ROOM * side) / SIDE;
  pen.drawImage(art.shaded, x - room, y - room, side + 2 * room, side + 2 * room);
  lightUp(art, PASS.from + PASS.way * pass);
  pen.globalCompositeOperation = "lighter";
  pen.globalAlpha = seen * 0.75;
  pen.drawImage(art.shine, x, y, side, side);
}

/** Only the leaves that the light is on now, as bright as it is there. */
function lightUp({ wreath, shine }: Art, at: number): void {
  const pen = shine.getContext("2d");
  if (pen === null) return;
  pen.globalCompositeOperation = "source-over";
  pen.clearRect(0, 0, SHINE, SHINE);
  pen.drawImage(wreath, 0, 0, SHINE, SHINE);
  pen.globalCompositeOperation = "source-in";
  const light = pen.createLinearGradient(at, 0, at + PASS.wide, PASS.wide);
  light.addColorStop(0, "#fff0");
  light.addColorStop(0.5, "#fff6d2");
  light.addColorStop(1, "#fff0");
  pen.fillStyle = light;
  pen.fillRect(0, 0, SHINE, SHINE);
}
