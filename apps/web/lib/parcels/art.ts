import { loadPicture } from "../slam/picture";
import { dressOf, dye, type Dress, type Look, type Rgb } from "./colours";
import { warmLights } from "./lights";
import { PARCEL_COIN, PARCEL_PARTS, reliefPath, zonesPath, type ParcelPart } from "./parcelFiles";
import { WRAPPINGS } from "./wrappings";
import type { ParcelKind } from "./parcelKind";

export type Parts = Readonly<Record<ParcelPart, HTMLCanvasElement>>;

export interface ParcelArt {
  readonly large: Parts;
  /** For its place: shrunk once and well, and not in every picture. */
  readonly little: Parts;
  readonly coins: HTMLImageElement;
}

/** The side of a part shrunk for its place. */
const LITTLE = 320;

/** The pictures of a wrapping in the colours of the look it was last seen in: in another look they are dyed again. */
const dyed = new Map<ParcelKind, { readonly look: string; readonly art: Promise<ParcelArt> }>();

/** The look `element` is drawn in. */
export function lookOf(element: Element): Look {
  const styles = getComputedStyle(element);
  const read = (token: string): Rgb => {
    const [red = 0, green = 0, blue = 0] = styles.getPropertyValue(token).trim().split(/\s+/u).map(Number);
    return [red, green, blue];
  };
  return { bright: read("--primary-rgb"), deep: read("--wheel-arc-top-rgb") };
}

/** All that is needed to draw one wrapping, the pictures of its light too: made only when the lid jumps, they would cost a tenth of a second there. */
export function loadParcelArt(kind: ParcelKind, look: Look): Promise<ParcelArt> {
  const name = [look.bright, look.deep].join(" ");
  const known = dyed.get(kind);
  if (known?.look === name) return known.art;
  const art = makeArt(kind, dressOf(kind, look));
  dyed.set(kind, { look: name, art });
  // The next one may have better luck.
  art.catch(() => dyed.delete(kind));
  return art;
}

async function makeArt(kind: ParcelKind, dress: Dress): Promise<ParcelArt> {
  const [coins, ...parts] = await Promise.all([
    loadPicture(PARCEL_COIN),
    ...PARCEL_PARTS.map(async (part) => {
      const [relief, zones] = await Promise.all([loadPicture(reliefPath(kind, part)), loadPicture(zonesPath(kind, part))]);
      const large = dyedPart(relief, zones, dress);
      return { part, large, little: shrunk(large) };
    })
  ]);
  const { light, speckColors } = WRAPPINGS[kind];
  warmLights(light, speckColors);
  const all = (size: "large" | "little"): Parts => Object.fromEntries(parts.map((one) => [one.part, one[size]])) as Parts;
  return { large: all("large"), little: all("little"), coins };
}

function sheet(width: number, height: number, willReadFrequently = false): { readonly canvas: HTMLCanvasElement; readonly pen: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const pen = canvas.getContext("2d", { willReadFrequently });
  if (pen === null) throw new Error("A canvas cannot be drawn on");
  return { canvas, pen };
}

function dyedPart(relief: HTMLImageElement, zones: HTMLImageElement, dress: Dress): HTMLCanvasElement {
  const { width, height } = relief;
  const pixels = (picture: HTMLImageElement): ImageData => {
    const { pen } = sheet(width, height, true);
    pen.drawImage(picture, 0, 0, width, height);
    return pen.getImageData(0, 0, width, height);
  };
  const image = pixels(relief);
  dye(image.data, pixels(zones).data, dress);
  const { canvas, pen } = sheet(width, height);
  pen.putImageData(image, 0, 0);
  return canvas;
}

/** By halves: in one step the fine lines would break. */
function shrunk(picture: HTMLCanvasElement): HTMLCanvasElement {
  if (picture.width <= LITTLE) return picture;
  const { canvas, pen } = sheet(picture.width / 2, picture.height / 2);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(picture, 0, 0, canvas.width, canvas.height);
  return shrunk(canvas);
}
